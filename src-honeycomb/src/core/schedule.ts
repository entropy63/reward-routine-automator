// Wall-clock scheduling. One alarm fires every minute and asks `dueWork` what
// is owed. Because the trigger is "the time has passed and today's run has not
// happened", a browser that was closed or asleep at the moment still runs the
// owed work on its next wake.

import type { Settings } from '../shared/settings.ts'
import type { ScheduleState } from '../shared/storage.ts'
import { localDayKey } from './verdicts.ts'

export function minutesOfDay(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number)
  return h * 60 + m
}

export function atTimeToday(hhmm: string, now: Date): number {
  const d = new Date(now)
  d.setHours(0, 0, 0, 0)
  return d.getTime() + minutesOfDay(hhmm) * 60_000
}

// Quiet hours: [start, end) in local wall-clock time. A window whose end is
// earlier than its start crosses midnight (23:00-07:00). Equal times mean
// an empty window.
export function inQuietHours(settings: Settings, now: Date): boolean {
  if (!settings.quietHoursEnabled) return false
  const start = minutesOfDay(settings.quietStart)
  const end = minutesOfDay(settings.quietEnd)
  const m = now.getHours() * 60 + now.getMinutes()
  if (start === end) return false
  return start < end ? m >= start && m < end : m >= start || m < end
}

export interface DueWork {
  scheduledRun: boolean
  nudge: boolean
  prowl: boolean
  startupConfirmed: boolean
}

export function dueWork(settings: Settings, state: ScheduleState, now: Date, jobRunning: boolean): DueWork {
  const today = localDayKey(now)
  const t = now.getTime()
  const scheduledRun =
    settings.scheduleEnabled &&
    !jobRunning &&
    state.lastScheduleDay !== today &&
    t >= atTimeToday(settings.scheduleTime, now) &&
    !(settings.oncePerDay && state.lastRunDay === today)
  // The nudge waits for a running job: it would list what that job is doing.
  const nudge = settings.nudgeEnabled && !jobRunning && state.lastNudgeDay !== today && t >= atTimeToday(settings.nudgeTime, now)
  const prowl = settings.prowlEnabled && !jobRunning && state.nextProwlAt != null && t >= state.nextProwlAt &&
    !inQuietHours(settings, now)
  const startupConfirmed = !jobRunning && state.pendingStartupAt != null && t >= state.pendingStartupAt
  return { scheduledRun, nudge, prowl, startupConfirmed }
}

// Next prowl round: a random point inside the user's wait window.
export function nextProwlAt(settings: Settings, now: number, random: () => number = Math.random): number {
  const span = settings.prowlMaxMin - settings.prowlMinMin
  return now + Math.round((settings.prowlMinMin + random() * span) * 60_000)
}

export function prowlSearchCount(random: () => number = Math.random): number {
  return 2 + Math.floor(random() * 4) // 2-5
}

export function randomDelayMs(minSec: number, maxSec: number, random: () => number = Math.random): number {
  return Math.round((minSec + random() * (maxSec - minSec)) * 1000)
}
