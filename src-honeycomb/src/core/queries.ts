// Query text helpers: parsing each source's response and the built-in topic
// generator. Fetching lives in the worker; everything here is pure.

export const MAX_QUERY_LEN = 90
export const RECENT_QUERY_MEMORY = 200

export const SEED_TOPICS = [
  'machine learning', 'typescript generics', 'home coffee brewing', 'electric vehicle batteries',
  'astrophotography', 'mechanical keyboards', 'indoor plant care', 'personal budgeting',
  'photography composition', 'docker compose', 'postgres indexing', '3d printing materials',
  'language learning', 'hiking trails', 'sourdough starter', 'chess openings', 'marathon training',
  'solar panels', 'ancient rome', 'deep sea creatures', 'volcano facts', 'jazz history',
  'board games', 'bird watching', 'origami', 'climate patterns', 'black holes', 'meal prep ideas',
  'retro video games', 'world capitals', 'ocean currents', 'renaissance art', 'tea varieties',
  'cycling routes', 'quantum computing', 'national parks', 'guitar chords', 'space missions',
]
const TOPIC_SUFFIXES = [
  'guide', 'tips', 'for beginners', 'explained', 'history', 'examples', 'facts', 'ideas',
  'best practices', 'common mistakes', 'step by step', 'near me', 'vs alternatives', 'basics',
]

export function trimQuery(text: unknown): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length <= MAX_QUERY_LEN) return clean
  const cut = clean.slice(0, MAX_QUERY_LEN)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()
}

const pick = <T>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length)]

export function seedTopic(random: () => number = Math.random): string {
  return pick(SEED_TOPICS, random)
}

export function localQuery(random: () => number = Math.random): string {
  return `${pick(SEED_TOPICS, random)} ${pick(TOPIC_SUFFIXES, random)}`
}

// api.bing.com/osjson.aspx answers ["seed", ["suggestion", ...]].
export function parseBingSuggest(json: unknown, seed: string): string[] {
  if (!Array.isArray(json) || !Array.isArray(json[1])) return []
  const lowerSeed = seed.toLowerCase()
  return (json[1] as unknown[])
    .map(trimQuery)
    .filter((q) => q.length >= 3 && q.toLowerCase() !== lowerSeed)
}

// Wikipedia's random summary: { title, description? }.
export function parseWikipedia(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const title = trimQuery((json as { title?: unknown }).title)
  return title.length >= 2 ? title : null
}

// uselessfacts.jsph.pl answers { text, ... }. A fact is a whole sentence; the
// first clause reads more like something a person would search for.
export function parseFact(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const text = String((json as { text?: unknown }).text ?? '').replace(/[`´]/g, "'")
  const clause = text.split(/(?<=[a-z0-9)])[.;:!?](\s|$)/i)[0]
  const q = trimQuery(clause)
  return q.split(' ').length >= 3 && !/https?:|www\./i.test(q) ? q : null
}

// Google Trends RSS titles, without an XML parser (none in a service worker).
export function parseTrendTitles(xml: string): string[] {
  if (xml.length > 2 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return []
  const decode = (text: string): string =>
    text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
      if (name[0] === '#') {
        const value = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
        return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : ''
      }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] || all
    })
  const titles: string[] = []
  for (const item of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)) {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(item[1])?.[1]
    if (!title) continue
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(title)
    const value = trimQuery(cdata ? cdata[1] : decode(title.replace(/<[^>]*>/g, '')))
    if (value) titles.push(value)
  }
  return [...new Set(titles)]
}

// The results URL Bing's own box submits to.
export function bingSearchUrl(query: string): string {
  return `https://www.bing.com/search?q=${encodeURIComponent(trimQuery(query))}&form=QBLH`
}

// Google Trends geos, rotated by day so one feed is not fetched every time.
export const TREND_GEOS = ['US', 'GB', 'CA', 'AU'] as const
export function trendGeo(day: Date = new Date()): string {
  const n = Math.floor(day.getTime() / 86_400_000)
  return TREND_GEOS[((n % TREND_GEOS.length) + TREND_GEOS.length) % TREND_GEOS.length]
}

export function queryKey(query: string): string {
  return trimQuery(query).toLowerCase()
}

// First candidate not searched recently, or null when all are repeats.
export function firstFresh(candidates: string[], recent: readonly string[]): string | null {
  const seen = new Set(recent)
  return candidates.find((c) => c && !seen.has(queryKey(c))) ?? null
}

export function rememberQuery(recent: readonly string[], query: string): string[] {
  const key = queryKey(query)
  if (!key) return [...recent]
  return [key, ...recent.filter((q) => q !== key)].slice(0, RECENT_QUERY_MEMORY)
}
