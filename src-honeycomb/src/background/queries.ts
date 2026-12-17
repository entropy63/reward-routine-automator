// Picking the next search query: enabled sources in the user's order, each on
// a short deadline, skipping anything searched recently. A source that fails
// rests for a while (30 s, doubling up to 5 min) so a dead host is skipped
// instead of costing a timeout on every search. Sources outside bing.com are
// used only while their optional host permission is granted. The next query
// is prefetched during the pause between searches so typing never waits on it.

import type { QuerySourceId } from '../shared/settings.ts'
import { QUERY_SOURCE_ORIGINS } from '../shared/settings.ts'
import { KEYS, getLocal, setLocal } from '../shared/storage.ts'
import {
  SourceCooldowns, firstFresh, localQuery, parseBingSuggest, parseFact, parseTrendTitles, parseWikipedia, rememberQuery,
  seedTopic, trendGeo,
} from '../core/queries.ts'

export interface Picked {
  query: string
  source: QuerySourceId
}

async function fetchText(url: string, timeoutMs = 6000): Promise<string> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetch(url, { signal: controller.signal, credentials: 'omit' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const text = await res.text()
    if (text.length > 2 * 1024 * 1024) throw new Error('response too large')
    return text
  } finally {
    clearTimeout(timer)
  }
}

let trendsCache: { at: number; geo: string; titles: string[] } | null = null

async function candidates(source: QuerySourceId): Promise<string[]> {
  switch (source) {
    case 'bingSuggest': {
      const seed = seedTopic()
      const json = JSON.parse(await fetchText(`https://api.bing.com/osjson.aspx?query=${encodeURIComponent(seed)}`))
      return shuffle(parseBingSuggest(json, seed))
    }
    case 'wikipedia': {
      const title = parseWikipedia(JSON.parse(await fetchText('https://en.wikipedia.org/api/rest_v1/page/random/summary')))
      return title ? [title] : []
    }
    case 'trends': {
      const geo = trendGeo()
      if (!trendsCache || trendsCache.geo !== geo || Date.now() - trendsCache.at > 3 * 3600_000) {
        const titles = parseTrendTitles(await fetchText(`https://trends.google.com/trending/rss?geo=${geo}`))
        if (!titles.length) throw new Error('no trending titles')
        trendsCache = { at: Date.now(), geo, titles }
      }
      return shuffle([...trendsCache.titles])
    }
    case 'facts': {
      const fact = parseFact(JSON.parse(await fetchText('https://uselessfacts.jsph.pl/api/v2/facts/random?language=en')))
      return fact ? [fact] : []
    }
    case 'local':
      return Array.from({ length: 5 }, () => localQuery())
  }
}

// Sources outside bing.com need their optional host permission; the
// dashboard asks for it when the source is turned on. Without it the source
// is skipped (a restored backup can list a source whose site was never
// granted).
export async function permitted(source: QuerySourceId): Promise<boolean> {
  const origin = QUERY_SOURCE_ORIGINS[source]
  if (!origin) return true
  try {
    return await chrome.permissions.contains({ origins: [origin] })
  } catch {
    return false
  }
}

const cooldowns = new SourceCooldowns()

export async function pickQuery(sources: QuerySourceId[]): Promise<Picked> {
  const recent = await getLocal<string[]>(KEYS.recentQueries, [])
  for (const source of sources) {
    if (!cooldowns.ready(source, Date.now()) || !(await permitted(source))) continue
    try {
      const list = await candidates(source)
      if (!list.length) throw new Error('nothing usable in the answer')
      cooldowns.succeeded(source)
      const query = firstFresh(list, recent)
      if (query) return { query, source }
    } catch (e) {
      const rest = cooldowns.failed(source, Date.now())
      console.warn(`query source ${source} failed; skipping it for ${Math.round(rest / 1000)} s`, e)
    }
  }
  // Every enabled source failed, rests or only had repeats: the built-in
  // generator stands in.
  for (let i = 0; i < 20; i++) {
    const query = firstFresh([localQuery()], recent)
    if (query) return { query, source: 'local' }
  }
  return { query: `${localQuery()} ${Math.floor(Math.random() * 1000)}`, source: 'local' }
}

export async function rememberSubmitted(query: string): Promise<void> {
  const recent = await getLocal<string[]>(KEYS.recentQueries, [])
  await setLocal(KEYS.recentQueries, rememberQuery(recent, query))
}

let prefetched: Promise<Picked> | null = null

export function prefetchQuery(sources: QuerySourceId[]): void {
  if (prefetched) return
  prefetched = pickQuery(sources)
  prefetched.catch(() => {})
}

export async function nextQuery(sources: QuerySourceId[]): Promise<Picked> {
  const pending = prefetched
  prefetched = null
  if (pending) {
    try {
      const picked = await pending
      const recent = await getLocal<string[]>(KEYS.recentQueries, [])
      if (firstFresh([picked.query], recent)) return picked
    } catch {
      /* fall through to a fresh pick */
    }
  }
  return pickQuery(sources)
}

function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[items[i], items[j]] = [items[j], items[i]]
  }
  return items
}
