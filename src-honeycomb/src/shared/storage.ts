// Everything kept in chrome.storage.local, with its shape. The worker is the
// only writer of these keys; the popup and dashboard read them and listen to
// chrome.storage.onChanged, so the UI never needs to poll.

import type { StepId } from './settings.ts'

export interface Activities {
  bingSearch: string | null
  dailySet: string | null
  bingApp: string | null
  visualSearch: string | null
}

// The page reader's raw answer. Values stay strings as the page shows them
// ("4,509", "40/60", "Day 4 of 7 · 1/1"); the pure verdicts parse them.
export interface RawStats {
  availablePoints: string | null
  readyToClaim: string | null
  dailyStreak: string | null
  stampBonus: string | null
  membership: string | null
  searchPoints: string | null
  activities: Activities
  keepEarning: { open: number; total: number } | null
}

export interface Stats extends RawStats {
  at: number // when the read finished
}

export interface HistoryPoint {
  day: string // local YYYY-MM-DD
  points: number // last balance seen that day
}

export type LogLevel = 'info' | 'ok' | 'warn' | 'error'
export interface LogEntry {
  at: number
  level: LogLevel
  step?: StepId | 'routine' | 'schedule'
  text: string
}

export type StepStatus = 'done' | 'skipped' | 'failed' | 'stopped'
export interface StepResult {
  step: StepId
  status: StepStatus
  note: string
  at: number
}

export type JobTrigger = 'manual' | 'startup' | 'schedule' | 'prowl' | 'nudge' | 'recovery'

export interface SearchProgress {
  remaining: number // searches left in the current batch
  round: number // batch number within this step (auto mode)
  startPair: [number, number] | null // points pair when the step started
  submitted: number // searches confirmed this step
  failures: number // consecutive failed attempts
  roundSubmitted?: number // searches confirmed in the current batch (the rate reading's denominator)
  pointsPerSearch?: number // the rate this step sizes its batches with
  via?: { url: number; typed: number; fallback: number } // how the confirmed searches went out
  typingTrouble?: string // why typing last failed, for the step note
}

export interface Job {
  id: string
  trigger: JobTrigger
  force: boolean // a manual step press runs even when the read says done
  queue: StepId[] // steps still to run, in order
  current: StepId | null
  search: SearchProgress | null
  searchCountOverride: number | null // prowl rounds use a small fixed count
  recoveryRound: number
  results: StepResult[]
  startedAt: number
  heartbeatAt: number
  status: string // live one-line status for the popup
}

export interface ScheduleState {
  lastRunDay: string | null // day a routine last completed (once-per-day)
  lastScheduleDay: string | null
  lastNudgeDay: string | null
  nextProwlAt: number | null
  pendingStartupAt: number | null // confirm countdown target
}

export const KEYS = {
  stats: 'stats',
  history: 'history',
  log: 'log',
  job: 'job',
  lastJob: 'lastJob',
  schedule: 'schedule',
  recentQueries: 'recentQueries',
  searchRate: 'searchRate', // RateMemory: the points a search earned, learned by the search step
} as const

export const EMPTY_SCHEDULE: ScheduleState = {
  lastRunDay: null,
  lastScheduleDay: null,
  lastNudgeDay: null,
  nextProwlAt: null,
  pendingStartupAt: null,
}

export async function getLocal<T>(key: string, fallback: T): Promise<T> {
  const got = await chrome.storage.local.get(key)
  return (got[key] ?? fallback) as T
}

export async function setLocal(key: string, value: unknown): Promise<void> {
  await chrome.storage.local.set({ [key]: value })
}
