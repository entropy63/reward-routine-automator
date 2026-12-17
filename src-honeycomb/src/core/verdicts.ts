// Pure judgments: "is this step already done today?", "how many searches does
// the day still need?", "did the batch move the points?". No chrome.* here, so
// every rule is covered by node tests and shared by the worker and the popup.

import type { RawStats, Stats } from '../shared/storage.ts'
import type { StepId } from '../shared/settings.ts'

export const POINTS_PER_SEARCH = 3
export const MAX_SEARCH_ROUNDS = 3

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
export function searchesNeeded(stats: Stats | null | undefined, now: Date = new Date()): number | null {
  if (!statsAreCurrent(stats, now)) return null
  const pair = progressPair(stats.searchPoints)
  if (!pair) return null
  return Math.max(0, Math.ceil((pair[1] - pair[0]) / POINTS_PER_SEARCH))
}

export interface Settlement {
  verdict: 'done' | 'continue'
  reason: 'cap' | 'maxRounds' | 'notCounting' | 'unknown' | 'progress'
  more: number
  note: string
}

// After a batch: stop at the cap, stop when the points did not move, stop at
// the round limit, otherwise run exactly what is still missing.
export function judgeSettlement(
  round: number,
  startPair: [number, number] | null,
  nowPair: [number, number] | null,
  maxRounds: number = MAX_SEARCH_ROUNDS,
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
  const more = Math.ceil((cap - done) / POINTS_PER_SEARCH)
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
