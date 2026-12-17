// The run engine. One job at a time, persisted after every step and every
// search, so a worker that Chrome suspends mid-run resumes where it stopped
// (the minute alarm notices a stale heartbeat). While a job runs, a cheap
// extension API call every 20 s keeps the worker alive.

import type { StepId } from '../shared/settings.ts'
import { STEP_LABEL, getSettings } from '../shared/settings.ts'
import type { Job, JobTrigger, ScheduleState, StepResult } from '../shared/storage.ts'
import { EMPTY_SCHEDULE, KEYS, getLocal, setLocal } from '../shared/storage.ts'
import { localDayKey, stepSkipReason } from '../core/verdicts.ts'
import { recoverySteps, routineQueue } from '../core/plan.ts'
import { nextProwlAt } from '../core/schedule.ts'
import { log } from './log.ts'
import { closeWorkspace, onWorkspaceClosedByUser } from './workspace.ts'
import { friendlyError } from './inject.ts'
import { STEPS, Stopped, lastStats, type StepContext } from './steps.ts'
import { readStats } from './stats.ts'
import { notifyFinished } from './notify.ts'
import { showBadge } from './badge.ts'

let controller: AbortController | null = null
let running: Promise<void> | null = null
let keepAlive: ReturnType<typeof setInterval> | null = null

const STALE_HEARTBEAT_MS = 90_000

onWorkspaceClosedByUser(() => {
  if (!running || controller?.signal.aborted) return
  void log('warn', 'The routine window was closed, so the run stopped.', 'routine')
  controller?.abort()
})

export function isRunning(): boolean {
  return running != null
}

export async function currentJob(): Promise<Job | null> {
  return getLocal<Job | null>(KEYS.job, null)
}

async function saveJob(job: Job | null): Promise<void> {
  showBadge(job)
  await setLocal(KEYS.job, job)
}

export async function getSchedule(): Promise<ScheduleState> {
  return { ...EMPTY_SCHEDULE, ...(await getLocal<Partial<ScheduleState>>(KEYS.schedule, {})) }
}

export async function patchSchedule(patch: Partial<ScheduleState>): Promise<void> {
  await setLocal(KEYS.schedule, { ...(await getSchedule()), ...patch })
}

export interface StartOptions {
  trigger: JobTrigger
  steps?: StepId[] // default: the full routine
  force?: boolean
  searchCount?: number
}

// Starts a job unless one is already running. Returns false when busy.
export async function startJob(opts: StartOptions): Promise<boolean> {
  if (running || (await liveJobElsewhere())) return false
  const settings = await getSettings()
  const queue = opts.steps ?? routineQueue(settings)
  if (!queue.length) {
    await log('warn', 'Nothing to run: every step is turned off.', 'routine')
    return false
  }
  const job: Job = {
    id: crypto.randomUUID(),
    trigger: opts.trigger,
    force: opts.force === true,
    queue: [...queue],
    current: null,
    search: null,
    searchCountOverride: opts.searchCount ?? null,
    recoveryRound: 0,
    results: [],
    startedAt: Date.now(),
    heartbeatAt: Date.now(),
    status: 'Starting',
  }
  await saveJob(job)
  const what = opts.steps ? queue.map((s) => STEP_LABEL[s]).join(', ') : 'the routine'
  await log('info', `Started ${what} (${opts.trigger}).`, 'routine')
  launch(job)
  return true
}

// A persisted job whose heartbeat is fresh belongs to a live runner (possibly
// a previous worker instance that has not been suspended yet).
async function liveJobElsewhere(): Promise<boolean> {
  const job = await currentJob()
  return !!job && Date.now() - job.heartbeatAt < STALE_HEARTBEAT_MS
}

// Called from the minute alarm and on worker start: resumes an interrupted job.
export async function resumeIfStale(): Promise<void> {
  if (running) return
  const job = await currentJob()
  if (!job) return
  const age = Date.now() - job.heartbeatAt
  if (age < STALE_HEARTBEAT_MS) return
  if (age > 30 * 60_000) {
    await log('warn', 'An interrupted run was too old to resume and was dropped.', 'routine')
    await saveJob(null)
    return
  }
  if (job.current) job.queue.unshift(job.current)
  job.current = null
  await log('info', 'Resuming the run after the browser paused the extension.', 'routine')
  launch(job)
}

export async function stopJob(): Promise<void> {
  const job = await currentJob()
  controller?.abort()
  await closeWorkspace()
  if (!running && job) {
    // No live runner in this worker: finish the bookkeeping here.
    await saveJob(null)
    await log('warn', 'Stopped.', 'routine')
  }
}

function launch(job: Job): void {
  controller = new AbortController()
  const signal = controller.signal
  keepAlive = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000)
  running = execute(job, signal)
    .catch((e) => log('error', `Run crashed: ${e instanceof Error ? e.message : e}`, 'routine'))
    .finally(() => {
      if (keepAlive) clearInterval(keepAlive)
      keepAlive = null
      running = null
      controller = null
    })
}

async function execute(job: Job, signal: AbortSignal): Promise<void> {
  const settings = await getSettings()
  const ctx: StepContext = {
    job,
    settings,
    signal,
    status: async (text) => {
      job.status = text
      job.heartbeatAt = Date.now()
      await saveJob(job)
    },
    save: async () => {
      job.heartbeatAt = Date.now()
      await saveJob(job)
    },
  }
  let recoveryOpen: number | null = null
  let stopped = false
  let aborted = false

  try {
    for (;;) {
      while (job.queue.length) {
        if (signal.aborted) throw new Stopped('stopped')
        const step = job.queue.shift()!
        job.current = step
        if (step !== 'search') job.search = null
        await ctx.save()

        const skip = job.force ? null : stepSkipReason(step, await lastStats())
        let result: StepResult
        if (skip) {
          result = { step, status: 'skipped', note: skip, at: Date.now() }
        } else {
          try {
            const outcome = await STEPS[step](ctx)
            result = { step, ...outcome, at: Date.now() }
          } catch (e) {
            if (e instanceof Stopped || signal.aborted) throw e
            result = { step, status: 'failed', note: friendlyError(e), at: Date.now() }
          }
        }
        job.results.push(result)
        job.current = null
        job.search = step === 'search' ? null : job.search
        await ctx.save()
        await log(
          result.status === 'failed' ? 'error' : result.status === 'skipped' ? 'info' : 'ok',
          `${STEP_LABEL[step]}: ${result.status === 'skipped' ? 'skipped, ' : result.status === 'failed' ? 'failed, ' : ''}${result.note}`,
          step,
        )
        // Without a readable account (signed out, offline, Rewards down) every
        // later step would fail the same way; stop and say why instead.
        if (step === 'stats' && result.status === 'failed' && !job.force) {
          aborted = true
          for (const rest of job.queue) job.results.push({ step: rest, status: 'skipped', note: 'Rewards could not be read', at: Date.now() })
          job.queue = []
          await log('warn', 'Stopped early: Rewards could not be read. Check that this browser profile is signed in to bing.com.', 'routine')
        }
      }
      if (aborted) break

      // Recovery: a full routine re-reads the account once at the end and
      // retries enabled steps that are provably unfinished.
      if (job.trigger === 'prowl' || job.force || !settings.steps.stats) break
      await ctx.status('Final check of today\'s progress')
      const stats = await readStats('full', settings.workWindow)
      const retry = recoverySteps(settings, stats, job.recoveryRound, recoveryOpen)
      if (!retry.length) break
      recoveryOpen = retry.length
      job.recoveryRound++
      job.queue = retry
      await log('info', `Recovery round ${job.recoveryRound}: retrying ${retry.map((s) => STEP_LABEL[s]).join(', ')}.`, 'routine')
    }
  } catch (e) {
    if (!(e instanceof Stopped) && !signal.aborted) throw e
    stopped = true
    if (job.current) job.results.push({ step: job.current, status: 'stopped', note: 'stopped', at: Date.now() })
  } finally {
    await closeWorkspace()
  }

  await finish(job, stopped, aborted)
}

async function finish(job: Job, stopped: boolean, aborted: boolean): Promise<void> {
  const today = localDayKey()
  const fullRoutine = !job.force && job.trigger !== 'prowl'
  const patch: Partial<ScheduleState> = {}
  if (!stopped && !aborted && fullRoutine) patch.lastRunDay = today
  if (job.trigger === 'prowl') {
    const settings = await getSettings()
    patch.nextProwlAt = settings.prowlEnabled ? nextProwlAt(settings, Date.now()) : null
  }
  if (Object.keys(patch).length) await patchSchedule(patch)

  job.current = null
  job.status = stopped ? 'Stopped' : 'Finished'
  await setLocal(KEYS.lastJob, { ...job, heartbeatAt: Date.now() })
  await saveJob(null)
  const failed = job.results.filter((r) => r.status === 'failed').length
  await log(stopped ? 'warn' : failed ? 'warn' : 'ok',
    stopped ? 'Stopped.' : `Finished in ${Math.round((Date.now() - job.startedAt) / 60000)} min${failed ? `, ${failed} step(s) failed` : ''}.`,
    'routine')
  if (!stopped && job.trigger !== 'prowl') await notifyFinished(job, await lastStats())
}
