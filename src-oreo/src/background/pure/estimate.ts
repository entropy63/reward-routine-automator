// "How many days / runs until the goal?" — a SOURCE-BY-SOURCE forecast, not a
// bare balance trend. Each way of earning is its own row, tagged by how sure we
// are of it:
//   read     — the page said so (search cap, streak sentence, perks, stamps)
//   learned  — an average of what past days actually paid (daily set, keep-earning)
//   guessed  — a setting/default or a card that disagreed with itself
//   off      — a source that exists but is not counted (streak not active, …)
// The day loop adds the sources up per forecast day (day 1 = today, using what
// is still LEFT today) until the goal is covered. Bing Star is never counted.
//
// Pure: everything comes in through EstimateInput, nothing is read or stored
// here. Honest edges: goal reached → 0, no goal/balance/data → no number, a
// falling balance never produces "0 days", fewer than 5 days of history → rough.

import type { HistoryEntry } from '../../shared/storage.ts'
import type { Settings } from '../../shared/settings.ts'
import type { Stats } from '../../shared/storage.ts'
import { localDayKey } from '../core/day.ts'
import { parsePoints, trendPerDay } from './history.ts'
import { parseStarCount, parseStreak } from './streaks.ts'
import {
  STAMP_BONUS_PTS, STAMP_TARGET, STREAK_KEYS, effectiveGoal, STREAK_LABEL, addDays, streakIsActive, streakReward,
} from './earning-rules.ts'
import type { StreakCard, StreakDayRow, StreakKey, StreakMode } from './earning-rules.ts'

export type SourceTag = 'read' | 'learned' | 'guessed' | 'off'

export interface EstimateInput {
  balance: number | null
  target: number
  /** Local day "YYYY-MM-DD" of forecast day 1. */
  today: string
  history: HistoryEntry[]
  /** Raw "40/150" search-points pair from the stats read. */
  searchPoints: string | null
  /** Sum of the daily-set tile points, when read. */
  dailySetTilePts: number | null
  dailySetProgress: { done: number; total: number } | null
  keepEarning: { open: number; total: number } | null
  streakCards: Partial<Record<StreakKey, StreakCard | null>>
  streakModes: Record<StreakKey, StreakMode>
  streakHistory: StreakDayRow[]
  /** Streaks already completed today: their next reward is tomorrow's. */
  streakDoneToday?: Partial<Record<StreakKey, boolean>>
  /** Stamp star count from the stamp bonus card ("11/12"), when read. */
  stamps: { lit: number; total: number } | null
  /** The dashboard perks, when read. */
  perks: { levelUp: number | null; defaultSearch: number | null } | null
  levelUpSetting: number
  defaultSearchSetting: number
  defaultSearchBing: boolean
  runsPerDay: number
}

export interface EstimateRow {
  id: string
  label: string
  /** Total points this source adds before the goal is reached. */
  pts: number
  /** pts / days — the average per day. */
  perDay: number
  tag: SourceTag
  note?: string
}

export interface Estimate {
  status: 'reached' | 'ok' | 'no-data' | 'no-goal'
  days: number | null
  runs: number | null
  low: number | null
  high: number | null
  rough: boolean
  perDay: number | null
  /** Local day the goal is expected on. */
  date: string | null
  breakdown: EstimateRow[]
  warnings: string[]
}

const MAX_DAYS = 3650
const HISTORY_FOR_LEARNING = 7
const ROUGH_BELOW_DAYS = 5

// "40/150" → { done, total }; null when it is not a pair.
function pair(value: string | null): { done: number; total: number } | null {
  const m = value ? /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/.exec(value) : null
  if (!m) return null
  const done = Number(m[1].replace(/,/g, '')), total = Number(m[2].replace(/,/g, ''))
  return total >= 0 && done >= 0 ? { done, total } : null
}

function average(values: number[]): number | null {
  const ok = values.filter((v) => Number.isFinite(v) && v > 0)
  return ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : null
}

interface Source {
  id: string
  label: string
  tag: SourceTag
  note?: string
  /** Points on forecast day k (1 = today). */
  at: (k: number, date: string) => number
}

interface Run { days: number | null; totals: Map<string, number>; stampDay: string | null; stamps: boolean }

export function estimateGoal(input: EstimateInput): Estimate {
  const empty = (status: Estimate['status'], extra: Partial<Estimate> = {}): Estimate => ({
    status, days: null, runs: null, low: null, high: null, rough: input.history.length < ROUGH_BELOW_DAYS,
    perDay: null, date: null, breakdown: [], warnings: [], ...extra,
  })
  if (!(input.target > 0)) return empty('no-goal')
  if (input.balance == null || !Number.isFinite(input.balance)) return empty('no-data')
  if (input.balance >= input.target) return { ...empty('reached'), days: 0, runs: 0, low: 0, high: 0, perDay: 0, date: input.today }

  const warnings: string[] = []
  const recent = input.history.slice(-HISTORY_FOR_LEARNING)
  if (recent.length >= 2 && recent[recent.length - 1].last - recent[0].first < 0) {
    warnings.push('The balance fell recently (a redeem?), so the pace comes from the earning rules, not the balance trend.')
  }

  // ---- build the sources ----
  const sources: Source[] = []
  const inactive: EstimateRow[] = []
  const needed = input.target - input.balance

  const search = pair(input.searchPoints)
  if (search) {
    const left = Math.max(0, search.total - search.done)
    sources.push({ id: 'search', label: 'Search points', tag: 'read', note: `${search.total}/day cap`, at: (k) => (k === 1 ? left : search.total) })
  }

  const dsProgress = input.dailySetProgress
  const dsDoneToday = !!dsProgress && dsProgress.total > 0 && dsProgress.done >= dsProgress.total
  const dsLearned = average(input.streakHistory.slice(-HISTORY_FOR_LEARNING).map((r) => r.dailySetPts ?? 0))
  const dsValue = input.dailySetTilePts != null && input.dailySetTilePts > 0 ? input.dailySetTilePts : dsLearned
  if (dsValue != null) {
    sources.push({ id: 'dailySet', label: 'Daily set', tag: input.dailySetTilePts ? 'read' : 'learned',
      at: (k) => (k === 1 && dsDoneToday ? 0 : dsValue) })
  }

  const keLearned = average(input.streakHistory.slice(-HISTORY_FOR_LEARNING).map((r) => r.keepEarningPts ?? 0))
  if (keLearned != null) {
    const keDone = !!input.keepEarning && input.keepEarning.open === 0
    sources.push({ id: 'keepEarning', label: 'Keep earning', tag: 'learned', at: (k) => (k === 1 && keDone ? 0 : keLearned) })
  }

  // Streaks. An inactive one stays in the breakdown as a 0 row so the user sees WHY.
  const streakSources: Array<Source & { card: StreakCard; shift: number }> = []
  for (const key of STREAK_KEYS) {
    const card = input.streakCards[key] ?? null
    const verdict = streakIsActive(key, input.streakModes[key] ?? 'auto', card, input.streakHistory, input.today)
    if (!card || !verdict.active) {
      if (card || input.streakModes[key] === 'on') {
        inactive.push({ id: `streak.${key}`, label: STREAK_LABEL[key], pts: 0, perDay: 0, tag: 'off', note: verdict.reason })
      }
      continue
    }
    const shift = input.streakDoneToday?.[key] ? 1 : 0
    streakSources.push({ id: `streak.${key}`, label: STREAK_LABEL[key], card, shift, tag: card.guessed ? 'guessed' : 'read',
      note: `day ${card.day}/${card.of}: ${card.next}/day, ${card.final} on day ${card.of}`,
      at: (k) => (k > shift ? streakReward(card, k - shift).pts : 0) })
  }

  // Monthly bonuses, paid on the 1st (the day AFTER today at the earliest).
  const levelRead = input.perks?.levelUp != null
  const levelPts = levelRead ? (input.perks!.levelUp as number) : input.levelUpSetting
  if (levelPts > 0) {
    sources.push({ id: 'levelUp', label: 'Monthly level-up bonus', tag: levelRead ? 'read' : 'guessed',
      at: (k, date) => (k > 1 && date.endsWith('-01') ? levelPts : 0) })
  }
  if (input.defaultSearchBing) {
    const dsRead = input.perks?.defaultSearch != null
    const pts = dsRead ? (input.perks!.defaultSearch as number) : input.defaultSearchSetting
    if (pts > 0) {
      sources.push({ id: 'defaultSearch', label: 'Default-search bonus', tag: dsRead ? 'read' : 'guessed',
        at: (k, date) => (k > 1 && date.endsWith('-01') ? pts : 0) })
    }
  }

  // ---- the day loop ----
  const stampStart = input.stamps ? input.stamps.lit : 0
  const stampTarget = input.stamps && input.stamps.total > 0 ? input.stamps.total : STAMP_TARGET
  const simulate = (mul: Record<SourceTag, number>, extra: Source[] = []): Run => {
    const all = [...sources, ...extra]
    const live = all.filter((s) => mul[s.tag] > 0)
    const liveStreaks = streakSources.filter((s) => mul[s.tag] > 0)
    const totals = new Map<string, number>()
    let stamps = stampStart, got = 0, stampDay: string | null = null, usedStamps = false
    for (let k = 1; k <= MAX_DAYS; k++) {
      const date = addDays(input.today, k - 1)
      for (const s of live) {
        const v = s.at(k, date) * mul[s.tag]
        if (v) { totals.set(s.id, (totals.get(s.id) ?? 0) + v); got += v }
      }
      for (const s of liveStreaks) {
        const v = s.at(k, date) * mul[s.tag]
        if (v) { totals.set(s.id, (totals.get(s.id) ?? 0) + v); got += v }
        if (k > s.shift && streakReward(s.card, k - s.shift).stamp) {
          usedStamps = true
          if (++stamps >= stampTarget) {
            stamps -= stampTarget
            totals.set('stamp', (totals.get('stamp') ?? 0) + STAMP_BONUS_PTS); got += STAMP_BONUS_PTS
            stampDay = stampDay ?? date
          }
        }
      }
      if (got >= needed) return { days: k, totals, stampDay, stamps: usedStamps }
    }
    return { days: null, totals, stampDay, stamps: usedStamps }
  }
  const MID = { read: 1, learned: 1, guessed: 1, off: 0 }

  let main = simulate(MID)
  let fallback: Source | null = null
  // No EARNING source at all (the monthly bonuses alone are not a pace) → lean
  // on the balance trend instead.
  const core = sources.some((x) => x.id !== 'levelUp' && x.id !== 'defaultSearch') || streakSources.length > 0
  if (!core) {
    const trend = trendPerDay(input.history)
    if (trend == null) return empty('no-data', { warnings, breakdown: inactive })
    fallback = { id: 'trend', label: 'Balance trend', tag: 'learned', note: 'average of recent days', at: () => trend }
    main = simulate(MID, [fallback])
  }
  if (main.days == null) return empty('no-data', { warnings, breakdown: inactive })

  const extra = fallback ? [fallback] : []
  const fast = simulate({ read: 1, learned: 1.2, guessed: 1, off: 0 }, extra)
  const slow = simulate({ read: 1, learned: 0.7, guessed: 0, off: 0 }, extra)
  const days = main.days
  const low = Math.min(days, fast.days ?? days)
  const high = slow.days == null ? null : Math.max(days, slow.days)

  const rows: EstimateRow[] = []
  const tagOf = new Map<string, Source>()
  for (const s of [...sources, ...streakSources, ...extra]) tagOf.set(s.id, s)
  for (const [id, pts] of main.totals) {
    if (id === 'stamp') continue
    const s = tagOf.get(id)!
    rows.push({ id, label: s.label, pts, perDay: pts / days, tag: s.tag, note: s.note })
  }
  if (main.totals.has('stamp')) {
    const pts = main.totals.get('stamp') as number
    rows.push({ id: 'stamp', label: 'Stamp bonus', pts, perDay: pts / days, tag: input.stamps ? 'read' : 'guessed',
      note: `12 stamps · expected ${main.stampDay}` })
  }
  rows.push(...inactive)
  if (!input.stamps && main.stamps) warnings.push('Stamp count not read; assumed 0 stamps so far.')

  return {
    status: 'ok', days, runs: days * Math.max(1, Math.round(input.runsPerDay || 1)), low, high,
    rough: input.history.length < ROUGH_BELOW_DAYS, perDay: needed / days,
    date: addDays(input.today, days - 1), breakdown: rows, warnings,
  }
}

// Glue: the saved settings + last stats + histories → one estimate. The popup
// and the dashboard both call this, so they can never disagree.
export function estimateFromState(state: {
  settings: Settings
  stats: Stats | null
  history: HistoryEntry[]
  streakHistory: StreakDayRow[]
  today: string
}): Estimate {
  const { settings, stats, history, streakHistory, today } = state
  const goal = effectiveGoal(settings)
  const available = parsePoints(stats?.availablePoints)
  const ds = parseStreak(stats?.activities?.dailySet)
  const doneToday = (value: string | null | undefined): boolean => {
    const s = parseStreak(value)
    return !!s && s.done != null && s.total != null && s.total > 0 && s.done >= s.total
  }
  // Only a read from today says anything about today.
  const current = stats?.at != null && localDayKey(new Date(stats.at)) === today
  const acts = current ? stats?.activities : null
  const star = parseStarCount(stats?.stampBonus)
  return estimateGoal({
    balance: available, target: goal.target, today, history,
    searchPoints: stats?.searchPoints ?? null,
    dailySetTilePts: stats?.dailySetPts ?? null,
    dailySetProgress: ds && ds.done != null && ds.total != null ? { done: ds.done, total: ds.total } : null,
    keepEarning: stats?.keepEarning ?? null,
    streakCards: stats?.streakCards ?? {},
    streakModes: {
      search: settings.streakSearchMode, dailySet: settings.streakDailySetMode, edge: settings.streakEdgeMode,
      bingApp: settings.streakBingAppMode, visual: settings.streakVisualMode,
    },
    streakHistory,
    streakDoneToday: {
      search: doneToday(acts?.bingSearch), dailySet: doneToday(acts?.dailySet),
      bingApp: doneToday(acts?.bingApp), visual: doneToday(acts?.visualSearch),
    },
    stamps: star ? { lit: star.lit, total: star.total } : null,
    perks: stats?.perks ?? null,
    levelUpSetting: settings.bonusLevelUpPts,
    defaultSearchSetting: settings.bonusDefaultSearchPts,
    defaultSearchBing: settings.defaultSearchBing,
    runsPerDay: settings.runsPerDay,
  })
}
