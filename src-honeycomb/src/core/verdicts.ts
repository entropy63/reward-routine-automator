// Pure judgments: "is this step already done today?", "how many searches does
// the day still need?", "did the batch move the points?". No chrome.* here, so
// every rule is covered by node tests and shared by the worker and the popup.

import type { RawStats, Stats } from '../shared/storage.ts'
import type { StepId } from '../shared/settings.ts'

// Points one web search earns when nothing better is known (level 2: 3
// points x 20 searches = the "60/60" cap). The search step learns the
// account's real rate from its own batches (readRate below).
export const POINTS_PER_SEARCH = 3
export const MAX_SEARCH_ROUNDS = 3
// A sanity limit on one batch, whatever a misread pair asks for.
export const MAX_SEARCHES_PER_BATCH = 100
// How long a learned rate is trusted before the default is tried again.
export const RATE_MEMORY_DAYS = 7

export function localDayKey(date: Date = new Date()): string {
  const y = date.getFullYear()
  const m = String(date.getMonth() + 1).padStart(2, '0')
  const d = String(date.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}

// The trailing "X/Y" of a stat value: "40/60" or "Day 4 of 7 · 1/1".
export function progressPair(value: unknown): [number, number] | null {
  if (typeof value !== 'string') return null
  const match = value.trim().match(/(\d+)\s*\/\s*(\d+)$/)
  if (!match) return null
  const pair: [number, number] = [Number(match[1]), Number(match[2])]
  return pair[1] > 0 ? pair : null
}

export function pairDone(value: unknown): boolean {
  const pair = progressPair(value)
  return !!pair && pair[0] >= pair[1]
}

// "4,509" / "4 509" / "4.509 pts" -> 4509. Null for anything without digits.
export function parsePoints(value: unknown): number | null {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null
  if (typeof value !== 'string') return null
  const digits = value.replace(/[^\d]/g, '')
  return digits ? Number(digits) : null
}

// A read speaks for the day it was taken on only: every count resets at
// local midnight.
export function statsAreCurrent(stats: Stats | null | undefined, now: Date = new Date()): stats is Stats {
  return !!stats && typeof stats.at === 'number' && localDayKey(new Date(stats.at)) === localDayKey(now)
}

// The reason a step can be skipped, or null when it should run. Unknown,
// stale or unreadable values never skip: the only wrong answer is skipping
// work that is not done.
export function stepSkipReason(step: StepId, stats: Stats | null | undefined, now: Date = new Date()): string | null {
  if (!statsAreCurrent(stats, now)) return null
  switch (step) {
    case 'search':
      return pairDone(stats.searchPoints) ? `search points already ${stats.searchPoints}` : null
    case 'claim': {
      const pending = parsePoints(stats.readyToClaim)
      return pending === 0 ? 'nothing waiting to claim' : null
    }
    case 'dailySet':
      return pairDone(stats.activities.dailySet) ? 'daily set already complete' : null
    case 'keepEarning': {
      const counts = stats.keepEarning
      if (!counts || counts.total <= 0) return null
      return counts.open > 0 ? null : `all ${counts.total} activities done`
    }
    case 'imageSearch':
      return pairDone(stats.activities.visualSearch) ? 'image search already done today' : null
    case 'stats':
      return null
  }
}

// Searches still needed to reach the search cap, or null when unknown.
export function searchesNeeded(
  stats: Stats | null | undefined,
  now: Date = new Date(),
  pointsPerSearch: number = POINTS_PER_SEARCH,
): number | null {
  if (!statsAreCurrent(stats, now)) return null
  const pair = progressPair(stats.searchPoints)
  if (!pair) return null
  return searchesFor(pair, pointsPerSearch)
}

// A whole number of points from 1 to 10, or null.
export function validRate(value: unknown): number | null {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 10 ? value : null
}

// Searches that bring `pair` to its cap at `pointsPerSearch` points each.
export function searchesFor(pair: [number, number], pointsPerSearch: number = POINTS_PER_SEARCH): number {
  const rate = validRate(pointsPerSearch) ?? POINTS_PER_SEARCH
  return Math.min(MAX_SEARCHES_PER_BATCH, Math.max(0, Math.ceil((pair[1] - pair[0]) / rate)))
}

export interface RateReading {
  rate: number // points one search earned
  clean: boolean // every search of the batch counted, at exactly this rate
}

// What a finished batch says about the points one search earns: the gain
// over the batch's confirmed searches, rounded, then nudged to the smallest
// whole rate that could have produced that gain (Bing credits whole
// searches, so the rate divides the gain and rate x searches >= gain; this
// keeps "5 of 7 searches counted at 3" from reading as "2 a search"). Null
// when the batch says nothing reliable: it reached the cap (the cap cuts the
// gain short), the cap changed between the reads, nothing moved, or under
// half a point a search moved (most searches did not count; not a rate).
export function readRate(
  startPair: [number, number] | null,
  nowPair: [number, number] | null,
  searches: number,
): RateReading | null {
  if (!startPair || !nowPair || !(searches >= 1)) return null
  const [start, cap] = startPair
  const [done, nowCap] = nowPair
  if (nowCap !== cap || done >= nowCap) return null
  const gain = done - start
  if (gain < 1) return null
  const exact = gain / searches
  let rate = Math.round(exact)
  if (rate < 1 || rate > 10) return null
  if (rate * searches < gain || gain % rate !== 0) {
    let fitted: number | null = null
    for (let r = Math.max(1, Math.ceil(exact)); r <= 10 && fitted == null; r++) if (gain % r === 0) fitted = r
    rate = fitted ?? Math.min(10, Math.ceil(exact))
  }
  return { rate, clean: rate * searches === gain }
}

// The rate to size the next batch with. A clean reading replaces the current
// rate; an unclean one (some searches did not count, or the dashboard lags)
// may only raise it, so a batch whose searches were not counting never makes
// the next batch bigger.
export function nextRate(current: number, reading: RateReading | null): number {
  if (!reading) return current
  return reading.clean ? reading.rate : Math.max(current, reading.rate)
}

// A learned rate, kept with the day it was learned.
export interface RateMemory {
  day: string // local YYYY-MM-DD
  pointsPerSearch: number
}

// The rate a new search step starts from. A rate learned today is used as
// is. An older one (under RATE_MEMORY_DAYS) only when it is above the
// default: a clean reading can only fall short of the true rate (if 1 of 3
// searches counted, 3 points over 3 searches reads as 1), and a low rate
// carried into the next days would oversize every batch. A low rate is
// learned again by the day's first batch instead.
export function rememberedRate(memory: RateMemory | null | undefined, now: Date = new Date()): number {
  const rate = validRate(memory?.pointsPerSearch)
  if (!memory || rate == null || typeof memory.day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(memory.day)) {
    return POINTS_PER_SEARCH
  }
  const [y, m, d] = memory.day.split('-').map(Number)
  const learned = new Date(y, m - 1, d).getTime()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const ageDays = Math.round((today - learned) / 86_400_000)
  if (ageDays === 0) return rate
  return ageDays > 0 && ageDays < RATE_MEMORY_DAYS ? Math.max(rate, POINTS_PER_SEARCH) : POINTS_PER_SEARCH
}

export interface Settlement {
  verdict: 'done' | 'continue'
  reason: 'cap' | 'maxRounds' | 'notCounting' | 'unknown' | 'progress'
  more: number
  note: string
}

// After a batch: stop at the cap, stop when the points did not move, stop at
// the round limit, otherwise run exactly what is still missing at
// `pointsPerSearch` points a search.
export function judgeSettlement(
  round: number,
  startPair: [number, number] | null,
  nowPair: [number, number] | null,
  maxRounds: number = MAX_SEARCH_ROUNDS,
  pointsPerSearch: number = POINTS_PER_SEARCH,
): Settlement {
  if (!nowPair) return { verdict: 'done', reason: 'unknown', more: 0, note: 'search progress could not be re-read' }
  const [done, cap] = nowPair
  if (done >= cap) return { verdict: 'done', reason: 'cap', more: 0, note: `${done}/${cap} points, cap reached` }
  if (round >= maxRounds) {
    return { verdict: 'done', reason: 'maxRounds', more: 0, note: `stopped at ${done}/${cap} after ${round} batches` }
  }
  if (startPair && done <= startPair[0]) {
    return { verdict: 'done', reason: 'notCounting', more: 0, note: `searches stopped counting at ${done}/${cap}` }
  }
  const more = searchesFor(nowPair, pointsPerSearch)
  return { verdict: 'continue', reason: 'progress', more, note: `${done}/${cap} points, ${more} more needed` }
}

// The dashboard and Earn reads each see part of the account; prefer the page
// that owns each value and fall back to the other.
export function mergeStats(dashboard: RawStats | null, earn: RawStats | null, at: number): Stats {
  const a = dashboard
  const b = earn
  const pick = <K extends keyof RawStats>(key: K, first: RawStats | null, second: RawStats | null) =>
    (first?.[key] ?? second?.[key] ?? null) as RawStats[K]
  const act = (key: keyof RawStats['activities']) => b?.activities?.[key] ?? a?.activities?.[key] ?? null
  const isStars = (v: unknown) => typeof v === 'string' && /^\d+\/\d+$/.test(v)
  return {
    at,
    availablePoints: pick('availablePoints', a, b),
    readyToClaim: pick('readyToClaim', a, b),
    dailyStreak: pick('dailyStreak', a, b),
    stampBonus: isStars(a?.stampBonus) ? a!.stampBonus : isStars(b?.stampBonus) ? b!.stampBonus : pick('stampBonus', a, b),
    membership: pick('membership', a, b),
    searchPoints: pick('searchPoints', a, b),
    activities: {
      bingSearch: act('bingSearch'),
      dailySet: act('dailySet'),
      bingApp: act('bingApp'),
      visualSearch: act('visualSearch'),
    },
    keepEarning: pick('keepEarning', b, a),
  }
}

// Fresh values win; a value the new read missed keeps today's last known one
// so a partial read never blanks the popup.
export function overlayStats(previous: Stats | null, next: Stats, now: Date = new Date()): Stats {
  if (!statsAreCurrent(previous, now)) return next
  const out: Stats = { ...next, activities: { ...next.activities } }
  for (const key of Object.keys(out) as (keyof Stats)[]) {
    if (key === 'activities' || key === 'at') continue
    if (out[key] == null && previous[key] != null) (out as unknown as Record<string, unknown>)[key] = previous[key]
  }
  for (const key of Object.keys(out.activities) as (keyof Stats['activities'])[]) {
    if (out.activities[key] == null) out.activities[key] = previous.activities[key]
  }
  return out
}
