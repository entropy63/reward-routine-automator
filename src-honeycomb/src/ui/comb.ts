// The comb: one hexagonal cell per routine step, filled with honey as today's
// progress for that step rises and capped when it is complete. This file is
// the pure half (geometry and the reading of stats into cells and streaks);
// today.ts draws it. The tests import it directly.

import type { Settings, StepId } from '../shared/settings.ts'
import { STEP_LABEL } from '../shared/settings.ts'
import type { Stats } from '../shared/storage.ts'
import { parsePoints, progressPair, statsAreCurrent } from '../core/verdicts.ts'

export type Point = [number, number]

// A pointy-top hexagon filling a w × h box (h = w × 2/√3 is regular).
export function hexPoints(w: number, h: number, inset = 0): Point[] {
  const left = inset
  const right = w - inset
  const top = inset
  const bottom = h - inset
  const cx = w / 2
  const q = (bottom - top) / 4
  return [[cx, top], [right, top + q], [right, bottom - q], [cx, bottom], [left, bottom - q], [left, top + q]]
}

const round = (n: number): string => String(Math.round(n * 100) / 100)

// A closed path through the points with each corner softened by a quadratic
// curve that starts `r` before the corner and ends `r` after it.
export function roundedPath(points: Point[], r: number): string {
  const n = points.length
  const toward = (from: Point, to: Point, d: number): Point => {
    const len = Math.hypot(to[0] - from[0], to[1] - from[1]) || 1
    const k = Math.min(d, len / 2) / len
    return [from[0] + (to[0] - from[0]) * k, from[1] + (to[1] - from[1]) * k]
  }
  let d = ''
  for (let i = 0; i < n; i++) {
    const prev = points[(i - 1 + n) % n]
    const corner = points[i]
    const next = points[(i + 1) % n]
    const a = toward(corner, prev, r)
    const b = toward(corner, next, r)
    d += `${i === 0 ? 'M' : 'L'}${round(a[0])} ${round(a[1])}Q${round(corner[0])} ${round(corner[1])} ${round(b[0])} ${round(b[1])}`
  }
  return d + 'Z'
}

export type CellState = 'done' | 'partial' | 'empty' | 'unknown'

export interface CombCell {
  step: StepId
  label: string
  value: string // short, shown with the cell: "40/60"
  fraction: number // 0..1, how full the cell is
  state: CellState
  detail: string // a sentence for tooltips and screen readers
}

const unknown = (step: StepId, why: string): CombCell =>
  ({ step, label: STEP_LABEL[step], value: '\u2014', fraction: 0, state: 'unknown', detail: `${STEP_LABEL[step]}: ${why}` })

function fromPair(step: StepId, done: number, total: number, noun: string): CombCell {
  const fraction = total > 0 ? Math.max(0, Math.min(1, done / total)) : 0
  const state: CellState = fraction >= 1 ? 'done' : fraction > 0 ? 'partial' : 'empty'
  return {
    step,
    label: STEP_LABEL[step],
    value: `${done}/${total}`,
    fraction,
    state,
    detail: `${STEP_LABEL[step]}: ${done} of ${total} ${noun}${state === 'done' ? ', complete' : ''}`,
  }
}

function pairCell(step: StepId, value: string | null | undefined, noun: string): CombCell {
  const pair = progressPair(value)
  return pair ? fromPair(step, pair[0], pair[1], noun) : unknown(step, value ? `reads "${value}"` : 'not found on the page')
}

export function combCell(step: StepId, stats: Stats | null, now: Date = new Date()): CombCell {
  if (!statsAreCurrent(stats, now)) return unknown(step, 'not read today')
  switch (step) {
    case 'search':
      return pairCell(step, stats.searchPoints, 'search points')
    case 'dailySet':
      return pairCell(step, stats.activities.dailySet, 'done')
    case 'imageSearch':
      return pairCell(step, stats.activities.visualSearch, 'done')
    case 'keepEarning': {
      const ke = stats.keepEarning
      if (!ke || ke.total <= 0) return unknown(step, 'no activities found')
      return fromPair(step, ke.total - ke.open, ke.total, 'activities done')
    }
    case 'claim': {
      const pending = parsePoints(stats.readyToClaim)
      if (pending == null) return unknown(step, 'not found on the page')
      return pending === 0
        ? { step, label: STEP_LABEL[step], value: '0', fraction: 1, state: 'done', detail: 'Claim points: nothing waiting to claim' }
        : { step, label: STEP_LABEL[step], value: `+${pending.toLocaleString('en-US')}`, fraction: 0, state: 'empty', detail: `Claim points: ${pending.toLocaleString('en-US')} points waiting to claim` }
    }
    case 'stats':
      return unknown(step, 'not a daily task')
  }
}

// The comb follows the routine's own order; the stats read is not a task.
export function combCells(settings: Settings, stats: Stats | null, now: Date = new Date()): CombCell[] {
  return settings.stepOrder.filter((s) => s !== 'stats').map((step) => combCell(step, stats, now))
}

export function combSummary(cells: CombCell[]): { done: number; total: number; known: boolean } {
  return { done: cells.filter((c) => c.state === 'done').length, total: cells.length, known: cells.some((c) => c.state !== 'unknown') }
}

// ---- streaks ---------------------------------------------------------------

export interface StreakInfo {
  day: number // completed days in the cycle ("Day 4 of 7" -> 4)
  of: number
  todayDone: boolean | null // today's own progress, when the value carries it
}

export function parseStreak(value: string | null | undefined): StreakInfo | null {
  const text = String(value ?? '')
  const m = /day\s+(\d+)\s+of\s+(\d+)/i.exec(text)
  if (!m) return null
  const day = Number(m[1])
  const of = Number(m[2])
  if (!(of > 0) || day < 0 || day > of) return null
  const pair = progressPair(text.slice(m.index + m[0].length))
  return { day, of, todayDone: pair ? pair[0] >= pair[1] : null }
}

export type PipState = 'done' | 'today-done' | 'today' | 'todo'

// The cycle as pips. "Day N of 7" counts completed days, today included once
// today's task is done; while it is still open, today is the next slot.
export function streakPips(info: StreakInfo): PipState[] {
  const of = Math.min(info.of, 14)
  const day = Math.min(info.day, of)
  return Array.from({ length: of }, (_, i): PipState => {
    if (info.todayDone === true && i === day - 1) return 'today-done'
    if (info.todayDone === false && i === day) return 'today'
    return i < day ? 'done' : 'todo'
  })
}

export const STREAK_SOURCES = [
  { key: 'dailySet', label: 'Daily set' },
  { key: 'bingSearch', label: 'Bing search' },
  { key: 'visualSearch', label: 'Image search' },
  { key: 'bingApp', label: 'Bing app' },
] as const

export interface Streak {
  key: (typeof STREAK_SOURCES)[number]['key']
  label: string
  info: StreakInfo
}

export function streaks(stats: Stats | null, now: Date = new Date()): Streak[] {
  if (!statsAreCurrent(stats, now)) return []
  const out: Streak[] = []
  for (const { key, label } of STREAK_SOURCES) {
    const info = parseStreak(stats.activities[key])
    if (info) out.push({ key, label, info })
  }
  return out
}
