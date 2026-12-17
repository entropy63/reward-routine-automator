// Service worker entry. Every listener is registered synchronously at the
// top level, as Manifest V3 requires for events that wake the worker.

import type { Command, CommandReply } from '../shared/messages.ts'
import { getSettings } from '../shared/settings.ts'
import { KEYS, setLocal } from '../shared/storage.ts'
import { dueWork, nextProwlAt, prowlSearchCount } from '../core/schedule.ts'
import { localDayKey, stepSkipReason } from '../core/verdicts.ts'
import { clearLog, log } from './log.ts'
import { restoreWorkspace, watchSpawnedTabs } from './workspace.ts'
import { getSchedule, isRunning, patchSchedule, resumeIfStale, startJob, stopJob, type StartResult } from './runner.ts'
import { NOTE, clearNotification, notifyNudge, notifyStartupPending } from './notify.ts'
import { lastStats } from './steps.ts'

const TICK = 'tick'
const STARTUP = 'startup'
const NUDGE_LATER = 'nudge-later'

watchSpawnedTabs()
// Any wake of the worker (an alarm, a message, a tab event) is a chance to
// pick up a run that a previous worker instance left unfinished. Every
// handler waits for this first, so a new run never races the old one.
const ready = restoreWorkspace()
  .catch(() => {})
  .then(() => resumeIfStale())
  .catch(() => {})

async function ensureTick(): Promise<void> {
  if (!(await chrome.alarms.get(TICK))) await chrome.alarms.create(TICK, { periodInMinutes: 1 })
}
// Alarms can be lost (an update, a profile restore); the minute tick is what
// every schedule hangs on, so every wake makes sure it exists.
void ensureTick().catch(() => {})

const BUSY = 'A run is already in progress.'
function startReply(result: StartResult): CommandReply {
  if (result === 'started') return { ok: true }
  return { ok: false, error: result === 'busy' ? BUSY : 'Nothing to run: every step is turned off.' }
}

chrome.runtime.onInstalled.addListener(async ({ reason }) => {
  await ensureTick()
  const settings = await getSettings()
  if (settings.prowlEnabled) await patchSchedule({ nextProwlAt: nextProwlAt(settings, Date.now()) })
  if (reason === 'install') {
    await log('info', 'Honeycomb installed. Sign in to bing.com in this profile, then press Run.', 'routine')
    chrome.runtime.openOptionsPage()
  }
})

chrome.runtime.onStartup.addListener(async () => {
  await ensureTick()
  await ready
  const settings = await getSettings()
  const schedule = await getSchedule()
  if (settings.prowlEnabled && schedule.nextProwlAt == null) {
    await patchSchedule({ nextProwlAt: nextProwlAt(settings, Date.now()) })
  }
  if (!settings.runOnStartup) return
  if (settings.oncePerDay && schedule.lastRunDay === localDayKey()) {
    await log('info', 'Startup: the routine already ran today.', 'schedule')
    return
  }
  if (settings.confirmStartup) {
    const at = Date.now() + settings.confirmDelaySec * 1000
    await patchSchedule({ pendingStartupAt: at })
    await chrome.alarms.create(STARTUP, { when: at })
    await notifyStartupPending(settings.confirmDelaySec)
  } else {
    await startJob({ trigger: 'startup' })
  }
})

async function runPendingStartup(): Promise<void> {
  const schedule = await getSchedule()
  if (schedule.pendingStartupAt == null) return
  await patchSchedule({ pendingStartupAt: null })
  await chrome.alarms.clear(STARTUP)
  clearNotification(NOTE.startup)
  if ((await startJob({ trigger: 'startup' })) === 'busy') await log('info', `Startup run skipped: ${BUSY.toLowerCase()}`, 'schedule')
}

// Stop also calls off a startup countdown that has not started its run.
async function cancelPendingStartup(): Promise<void> {
  if ((await getSchedule()).pendingStartupAt == null) return
  await patchSchedule({ pendingStartupAt: null })
  await chrome.alarms.clear(STARTUP)
  clearNotification(NOTE.startup)
  await log('info', 'Startup run cancelled.', 'schedule')
}

async function stop(): Promise<void> {
  await cancelPendingStartup()
  await stopJob()
}

async function onTick(): Promise<void> {
  await ready
  await resumeIfStale()
  const settings = await getSettings()
  const schedule = await getSchedule()
  const due = dueWork(settings, schedule, new Date(), isRunning())
  if (due.startupConfirmed) await runPendingStartup()
  if (due.scheduledRun) {
    await patchSchedule({ lastScheduleDay: localDayKey() })
    await log('info', `Scheduled run (${settings.scheduleTime}).`, 'schedule')
    // Busy (a run started a moment ago): the next tick tries again.
    if ((await startJob({ trigger: 'schedule' })) === 'busy') await patchSchedule({ lastScheduleDay: schedule.lastScheduleDay })
  }
  if (due.nudge) {
    await patchSchedule({ lastNudgeDay: localDayKey() })
    await notifyNudge(await lastStats())
  }
  if (due.prowl) {
    if (stepSkipReason('search', await lastStats())) {
      await patchSchedule({ nextProwlAt: nextProwlAt(settings, Date.now()) })
    } else if ((await startJob({ trigger: 'prowl', steps: ['search'], searchCount: prowlSearchCount() })) !== 'started') {
      await patchSchedule({ nextProwlAt: Date.now() + 5 * 60_000 })
    }
  }
  if (settings.prowlEnabled && schedule.nextProwlAt == null) {
    await patchSchedule({ nextProwlAt: nextProwlAt(settings, Date.now()) })
  } else if (!settings.prowlEnabled && schedule.nextProwlAt != null) {
    await patchSchedule({ nextProwlAt: null })
  }
}

chrome.alarms.onAlarm.addListener(async (alarm) => {
  if (alarm.name === TICK) await onTick()
  else if (alarm.name === STARTUP) {
    await ready
    await runPendingStartup()
  } else if (alarm.name === NUDGE_LATER) await notifyNudge(await lastStats())
})

chrome.notifications.onButtonClicked.addListener(async (id, button) => {
  clearNotification(id)
  await ready
  if (id === NOTE.startup) {
    if (button === 0) await runPendingStartup()
    else {
      await patchSchedule({ pendingStartupAt: null, lastRunDay: localDayKey() })
      await chrome.alarms.clear(STARTUP)
      await log('info', 'Startup run skipped for today.', 'schedule')
    }
  } else if (id === NOTE.nudge) {
    if (button === 0) await startJob({ trigger: 'nudge' })
    else await chrome.alarms.create(NUDGE_LATER, { delayInMinutes: 60 })
  }
})

// Keyboard shortcuts (chrome://extensions/shortcuts to change them).
chrome.commands.onCommand.addListener(async (name) => {
  await ready
  if (name === 'run-routine') {
    if ((await startJob({ trigger: 'manual' })) === 'busy') await log('info', BUSY, 'routine')
  } else if (name === 'stop-run') {
    await stop()
  }
})

chrome.notifications.onClicked.addListener((id) => {
  clearNotification(id)
  if (id === NOTE.finished || id === NOTE.nudge) chrome.runtime.openOptionsPage()
})

async function handle(command: Command): Promise<CommandReply> {
  await ready
  switch (command.type) {
    case 'runRoutine':
      return startReply(await startJob({ trigger: 'manual' }))
    case 'runSteps':
      return startReply(await startJob({ trigger: 'manual', steps: command.steps, force: true }))
    case 'stop':
      await stop()
      return { ok: true }
    case 'refreshStats': {
      if (isRunning()) return { ok: false, error: 'A run is in progress; it reads the stats itself.' }
      return startReply(await startJob({ trigger: 'manual', steps: ['stats'], force: true }))
    }
    case 'clearLog':
      await clearLog()
      return { ok: true }
    case 'resetHistory':
      await setLocal(KEYS.history, [])
      return { ok: true }
  }
}

chrome.runtime.onMessage.addListener((message: Command, sender, reply: (r: CommandReply) => void) => {
  // Only this extension's own pages may send commands.
  if (sender.id !== chrome.runtime.id || (sender.url && !sender.url.startsWith(chrome.runtime.getURL('')))) return false
  handle(message)
    .then(reply)
    .catch((e) => reply({ ok: false, error: e instanceof Error ? e.message : String(e) }))
  return true
})
