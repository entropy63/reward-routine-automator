// Pure data helpers for the Oreo Today tiles (WP3). No React, no storage, so
// they are unit-tested in tests/today-model.test.ts.
import type { Settings } from '../../shared/settings.ts'
import { STREAKS } from '../../shared/settings.ts'
import type { HistoryEntry, RunState, Stats, StreakHistory } from '../../shared/storage.ts'
import { parseStreak } from '../../background/pure/streaks.ts'
import { streakIsActive } from '../../background/pure/earning-rules.ts'
import type { StreakKey } from '../../background/pure/earning-rules.ts'
import { streakWeek } from '../lib/streak-week.ts'
import type { StreakDay } from '../lib/streak-week.ts'
import { loadPeak, savePeak } from '../lib/run-peak.ts'

// ---------- 14-day bars ----------
export interface DayBar { day: string; pts: number; ratio: number; last: boolean }
export interface DayBars { bars: DayBar[]; total: number; best: number; text: string }

/** One bar per recorded day: that day's earned points (last − first), scaled to the best day. */
export function dayBars(history: HistoryEntry[] | null | undefined, days = 14): DayBars {
  const recent = (Array.isArray(history) ? history : []).slice(-days)
  const pts = recent.map(e => Math.max(0, e.last - e.first))
  const best = Math.max(0, ...pts)
  const total = pts.reduce((a, b) => a + b, 0)
  const bars = recent.map((e, i) => ({ day: e.day, pts: pts[i], ratio: best > 0 ? pts[i] / best : 0, last: i === recent.length - 1 }))
  const text = recent.length < 2
    ? 'Daily points appear after a couple of days.'
    : `Points earned per day, last ${recent.length} days: ${total.toLocaleString('en-US')} in total, best day ${best.toLocaleString('en-US')}.`
  return { bars, total, best, text }
}

// ---------- goal gauge ----------
export interface GoalGauge { pct: number; toGo: number; reached: boolean }
export function goalGauge(balance: number | null, target: number): GoalGauge {
  if (balance == null || !(target > 0)) return { pct: 0, toGo: Math.max(0, target || 0), reached: false }
  return { pct: Math.max(0, Math.min(1, balance / target)), toGo: Math.max(0, target - balance), reached: balance >= target }
}

// ---------- streaks ----------
// settings.STREAKS keys → the earning-rules StreakKey they are judged by.
const STREAK_RULE_KEY: Record<string, StreakKey> = { bingSearch: 'search', dailySet: 'dailySet', bingApp: 'bingApp', visualSearch: 'visual' }
const MODE_OF = (s: Settings, k: StreakKey) => ({ search: s.streakSearchMode, dailySet: s.streakDailySetMode, edge: s.streakEdgeMode, bingApp: s.streakBingAppMode, visual: s.streakVisualMode })[k]

export interface StreakRow {
  key: string; label: string; days: StreakDay[]
  /** false = no card, switched off, or the day has not moved lately: draw it dimmed. */
  active: boolean
  /** Right-hand text: "day 4", "1 of 3", "not done", "off", "—". */
  note: string
  reason: string
}

/** Rows without any activity verdict (nothing dimmed): for callers that only have the stats, like the dashboard tile. */
export function plainStreakRows(stats: Stats | null, now = new Date()): StreakRow[] {
  return STREAKS.map(({ key, label }) => {
    const value = stats?.activities?.[key]
    const week = streakWeek(value, stats?.at, now)
    const info = parseStreak(value)
    const note = week.current === 'completed' ? (week.cycle && info?.day ? `day ${info.day}` : 'done')
      : week.current === 'pending' ? (info?.total && info.total > 1 && info.done != null ? `${info.done} of ${info.total}` : 'not done') : '—'
    return { key, label, days: week.days, active: true, note, reason: '' }
  })
}

export function streakRows(settings: Settings, stats: Stats | null, streakHistory: StreakHistory, today: string, now = new Date()): StreakRow[] {
  return STREAKS.map(({ key, label }) => {
    const value = stats?.activities?.[key]
    const week = streakWeek(value, stats?.at, now)
    const ruleKey = STREAK_RULE_KEY[key]
    const card = ruleKey ? stats?.streakCards?.[ruleKey] ?? null : null
    const verdict = ruleKey
      ? streakIsActive(ruleKey, MODE_OF(settings, ruleKey), card, streakHistory, today)
      : { active: true, reason: '' }
    // The dashboard text can exist without a card read; the card is what proves the streak is kept up.
    const active = verdict.active
    const info = parseStreak(value)
    let note = '—'
    if (!active) note = MODE_OF(settings, ruleKey!) === 'off' ? 'off' : stats ? 'not kept up' : 'not read yet'
    else if (week.current === 'completed') note = week.cycle && info?.day ? `day ${info.day}` : 'done'
    else if (week.current === 'pending') note = info?.total && info.total > 1 && info.done != null ? `${info.done} of ${info.total}` : 'not done'
    return { key, label, days: week.days, active, note, reason: verdict.reason }
  })
}

// ---------- live run ----------
export interface RunPeak { runId: number; peak: number; startDone: number | null }
/** Tracks, per batch run, the biggest `remaining` seen (the total) and the search points at the start. */
export function nextRunPeak(prev: RunPeak | null, batch: NonNullable<RunState['batch']>, done: number | null): RunPeak {
  if (!prev || prev.runId !== batch.runId) {
    const kept = loadPeak(batch.runId)
    const next = { runId: batch.runId, peak: Math.max(kept?.peak ?? 0, batch.remaining), startDone: kept?.startDone ?? done }
    savePeak(next)
    return next
  }
  const next = { ...prev, peak: Math.max(prev.peak, batch.remaining), startDone: prev.startDone ?? done }
  if (next.peak !== prev.peak || next.startDone !== prev.startDone) savePeak(next)
  return next
}

export interface RunView {
  kind: 'search' | 'routine'
  paused: boolean; pausing: boolean
  done: number; total: number
  pointsThisRun: number | null
  nextRunAt: number | null
  query: string | null
}

export function runView(rs: RunState, peak: RunPeak | null, doneNow: number | null, lastQuery: string | null): RunView | null {
  if (!rs.batch && !rs.routine) return null
  const paused = Boolean(rs.pause?.effectiveAt)
  const pausing = Boolean(rs.pause && !rs.pause.effectiveAt)
  const total = rs.batch ? Math.max(1, peak?.peak ?? rs.batch.remaining) : 0
  const done = rs.batch ? Math.max(0, total - rs.batch.remaining) : 0
  const gained = peak?.startDone != null && doneNow != null ? Math.max(0, doneNow - peak.startDone) : null
  return {
    kind: rs.routine ? 'routine' : 'search', paused, pausing, done, total,
    pointsThisRun: rs.batch ? gained : null,
    nextRunAt: rs.batch?.nextRunAt ?? null,
    query: rs.batch?.pendingQuery?.query ?? lastQuery,
  }
}

/** Seconds until `at`, as "12 s" / "1 m 05 s"; null when nothing is scheduled or it has passed. */
export function countdown(at: number | null, now: number): string | null {
  if (at == null) return null
  const s = Math.ceil((at - now) / 1000)
  if (s <= 0) return null
  return s < 60 ? `${s} s` : `${Math.floor(s / 60)} m ${String(s % 60).padStart(2, '0')} s`
}

/** Strip cells: filled count for done/total over `cells` (never more than the searches there are). */
export function stripCells(done: number, total: number, max = 20): { cells: number; filled: number } {
  const cells = Math.max(1, Math.min(total, max))
  return { cells, filled: Math.max(0, Math.min(cells, Math.round((done / Math.max(1, total)) * cells))) }
}
