// Notifications: the startup confirmation, the finish summary and the evening
// nudge. They replace Gingerbread's confirm and finish pages, so no extension
// page has to be exposed to websites.

import type { Job, Stats } from '../shared/storage.ts'
import { STEP_LABEL, getSettings } from '../shared/settings.ts'
import { buildPlan } from '../core/plan.ts'
import { pairDone, statsAreCurrent } from '../core/verdicts.ts'

export const NOTE = {
  startup: 'honeycomb-startup',
  finished: 'honeycomb-finished',
  nudge: 'honeycomb-nudge',
} as const

const ICON = 'icons/icon128.png'

function show(id: string, options: chrome.notifications.NotificationCreateOptions): Promise<void> {
  return new Promise((resolve) => {
    chrome.notifications.clear(id, () => {
      chrome.notifications.create(id, options, () => resolve())
    })
  })
}

export function notifyStartupPending(delaySec: number): Promise<void> {
  return show(NOTE.startup, {
    type: 'basic',
    iconUrl: ICON,
    title: 'Rewards routine starts soon',
    message: `The daily routine starts in ${delaySec} seconds.`,
    buttons: [{ title: 'Start now' }, { title: 'Skip today' }],
    requireInteraction: true,
    priority: 1,
  })
}

export function clearNotification(id: string): void {
  chrome.notifications.clear(id)
}

// What is still the user's to do: things the extension cannot do (the Bing
// app streak) plus anything that failed.
export function leftForYou(job: Job | null, stats: Stats | null): string[] {
  const left: string[] = []
  if (statsAreCurrent(stats) && stats.activities.bingApp != null && !pairDone(stats.activities.bingApp)) {
    left.push('Bing app streak (phone only)')
  }
  for (const r of job?.results ?? []) {
    if (r.status === 'failed' && !job!.results.some((o) => o.step === r.step && o.at > r.at && o.status === 'done')) {
      left.push(`${STEP_LABEL[r.step]} failed`)
    }
  }
  return [...new Set(left)]
}

export async function notifyFinished(job: Job, stats: Stats | null): Promise<void> {
  const done = job.results.filter((r) => r.status === 'done').length
  const left = leftForYou(job, stats)
  const balance = statsAreCurrent(stats) && stats.availablePoints ? `${stats.availablePoints} points. ` : ''
  await show(NOTE.finished, {
    type: 'basic',
    iconUrl: ICON,
    title: 'Rewards routine finished',
    message: `${balance}${done} step${done === 1 ? '' : 's'} done.${left.length ? ` Left for you: ${left.join(', ')}.` : ' Nothing left today.'}`,
    priority: 0,
  })
}

// The evening nudge: quiet when nothing is open.
export async function notifyNudge(stats: Stats | null): Promise<boolean> {
  const settings = await getSettings()
  let open: string[]
  if (!statsAreCurrent(stats)) {
    open = ["today's progress has not been checked yet"]
  } else {
    open = buildPlan(settings, stats)
      .filter((p) => p.action === 'run' && p.step !== 'stats')
      .map((p) => p.label)
    if (stats.activities.bingApp != null && !pairDone(stats.activities.bingApp)) open.push('Bing app streak')
  }
  if (!open.length) return false
  await show(NOTE.nudge, {
    type: 'basic',
    iconUrl: ICON,
    title: 'Rewards: still open today',
    message: open.join(', '),
    buttons: [{ title: 'Run it now' }, { title: 'Later' }],
    priority: 1,
  })
  return true
}
