// Points history: one balance per local day, newest last, capped. The chart
// shows day-over-day change in the recorded balance; redemptions show up as
// drops, so the trend only averages the gains.

import type { HistoryPoint } from '../shared/storage.ts'

export const HISTORY_DAYS = 120

export function recordBalance(history: HistoryPoint[], day: string, points: number): HistoryPoint[] {
  const clean = history.filter((p) => p && typeof p.day === 'string' && Number.isFinite(p.points))
  const without = clean.filter((p) => p.day !== day)
  without.push({ day, points })
  without.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  return without.slice(-HISTORY_DAYS)
}

export interface DailyGain {
  day: string
  gain: number
}

export function dailyGains(history: HistoryPoint[]): DailyGain[] {
  const out: DailyGain[] = []
  for (let i = 1; i < history.length; i++) {
    out.push({ day: history[i].day, gain: history[i].points - history[i - 1].points })
  }
  return out
}

// Average positive gain over the last `days` recorded changes, or null.
export function recentPace(history: HistoryPoint[], days = 7): number | null {
  const gains = dailyGains(history).slice(-days).filter((g) => g.gain > 0)
  if (!gains.length) return null
  return Math.round(gains.reduce((sum, g) => sum + g.gain, 0) / gains.length)
}

export interface GoalForecast {
  remaining: number
  percent: number
  days: number | null // days at the recent pace, null without a pace
}

export function goalForecast(balance: number | null, goal: number, pace: number | null): GoalForecast | null {
  if (!goal || balance == null) return null
  const remaining = Math.max(0, goal - balance)
  const percent = Math.min(100, Math.round((balance / goal) * 100))
  const days = remaining === 0 ? 0 : pace && pace > 0 ? Math.ceil(remaining / pace) : null
  return { remaining, percent, days }
}
