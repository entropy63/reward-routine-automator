// The run engine. One job at a time, persisted after every step and every
// search, so a run survives Chrome stopping the worker mid-run.
//
// An extension has a single service worker instance, so a persisted job that
// no runner in this worker owns was left behind by a worker that Chrome
// stopped (or that crashed). The first thing any wake does is resume it, or
// drop it when the browser restarted since, it is too old, or it keeps being
// interrupted (core/jobs.ts). Start, resume and stop run one at a time, so
// two wakes can never start two runners on the same job.
//
// While a job runs, a cheap extension API call every 20 s keeps the worker
// alive, and a watchdog ends a run that has shown no sign of life for 10
// minutes. Stop, closing the routine window and the watchdog end the run at
// once; a step still unwinding can no longer save the job or open tabs.

import type { StepId } from '../shared/settings.ts'
import { STEP_LABEL, getSettings } from '../shared/settings.ts'
import type { Job, JobTrigger, ScheduleState, StepResult } from '../shared/storage.ts'
import { EMPTY_SCHEDULE, KEYS, getLocal, setLocal } from '../shared/storage.ts'
import { localDayKey, stepSkipReason } from '../core/verdicts.ts'
import { recoverySteps, routineQueue } from '../core/plan.ts'
import { nextProwlAt } from '../core/schedule.ts'
import { DROP_NOTE, isStuck, resumeVerdict, STUCK_AFTER_MS } from '../core/jobs.ts'
import { log } from './log.ts'
import { closeWorkspace, hasWorkspace, onWorkspaceClosedByUser, setWorkspaceOpen } from './workspace.ts'
import { friendlyError } from './inject.ts'
import { STEPS, Stopped, lastStats, type StepContext } from './steps.ts'
import { readStats } from './stats.ts'
import { notifyFinished } from './notify.ts'
import { showBadge } from './badge.ts'

// What the engine keeps on a job besides the shared shape.
type RunJob = Job & {
  session?: string | null // the browser session that started it
  resumes?: number // times a new worker picked it up
  recoveryOpen?: number | null // open steps at the last recovery round
}

type EndReason = 'stopped' | 'closed' | 'stuck'
type Outcome = 'finished' | 'aborted' | 'stopped' | 'crashed'

let controller: AbortController | null = null
let running: Promise<void> | null = null
let keepAlive: ReturnType<typeof setInterval> | null = null
let endReason: EndReason | null = null
let lastSignOfLife = 0

onWorkspaceClosedByUser(() => {
  if (!running || controller?.signal.aborted) return
  void log('warn', 'The routine window was closed, so the run stopped.', 'routine')
  endRun('closed')
})

// One start, resume or stop at a time.
let turn: Promise<unknown> = Promise.resolve()
function exclusive<T>(fn: () => Promise<T>): Promise<T> {
  const next = turn.then(fn, fn)
  turn = next.catch(() => {})
  return next
}

// A random id kept in session storage: it survives the worker being stopped
// and is new after the browser (or the extension) restarts.
const SESSION_KEY = 'browserSession'
let session: Promise<string | null> | null = null
export function browserSession(): Promise<string | null> {
  session ??= (async () => {
    try {
      const got = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY]
      if (typeof got === 'string' && got) return got
      const id = crypto.randomUUID()
      await chrome.storage.session.set({ [SESSION_KEY]: id })
      return id
    } catch {
      return null // unknown: never a reason to drop a run
    }
  })()
  return session
}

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

// 'busy': a run is in progress. 'empty': every step is turned off.
export type StartResult = 'started' | 'busy' | 'empty'

export function startJob(opts: StartOptions): Promise<StartResult> {
  return exclusive(async () => {
    if (running) return 'busy'
    const settings = await getSettings()
    const queue = opts.steps ?? routineQueue(settings)
    if (!queue.length) {
      await log('warn', 'Nothing to run: every step is turned off.', 'routine')
      return 'empty'
    }
    const job: RunJob = {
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
      session: await browserSession(),
      resumes: 0,
      recoveryOpen: null,
    }
    await saveJob(job)
    const what = opts.steps ? queue.map((s) => STEP_LABEL[s]).join(', ') : 'the routine'
    await log('info', `Started ${what} (${opts.trigger}).`, 'routine')
    launch(job)
    return 'started'
  })
}

// Called on every wake (worker start, the minute alarm, browser start):
// picks up a run a stopped worker left behind, or drops it with a reason.
export function resumeIfStale(): Promise<void> {
  return exclusive(async () => {
    if (running) return
    const job = (await currentJob()) as RunJob | null
    if (!job) {
      // No run, yet a routine window from this browser session is still
      // open (its worker stopped between steps): close it.
      if (hasWorkspace()) await closeWorkspace()
      return
    }
    const verdict = resumeVerdict(job, Date.now(), await browserSession())
    if (verdict === 'none') return
    if (verdict !== 'resume') {
      await log('warn', DROP_NOTE[verdict], 'routine')
      await setLocal(KEYS.lastJob, { ...job, current: null, status: 'Interrupted', heartbeatAt: Date.now() })
      await saveJob(null)
      await closeWorkspace()
      return
    }
    if (job.current) job.queue.unshift(job.current)
    job.current = null
    job.resumes = (job.resumes ?? 0) + 1
    await log('info', 'Resuming the run after the browser paused the extension.', 'routine')
    launch(job)
  })
}

export function stopJob(): Promise<void> {
  return exclusive(async () => {
    if (running) {
      // The runner ends at once and does the bookkeeping itself.
      endRun('stopped')
      await closeWorkspace()
      return
    }
    // No runner in this worker: a job left behind is cleared here.
    const job = await currentJob()
    await closeWorkspace()
    if (job) {
      await setLocal(KEYS.lastJob, { ...job, current: null, status: 'Stopped', heartbeatAt: Date.now() })
      await saveJob(null)
      await log('warn', 'Stopped.', 'routine')
    }
  })
}

function endRun(reason: EndReason): void {
  if (!controller || controller.signal.aborted) return
  endReason = reason
  setWorkspaceOpen(false) // nothing may open routine tabs from here on
  controller.abort()
}

function launch(job: RunJob): void {
  const ctl = new AbortController()
  controller = ctl
  endReason = null
  lastSignOfLife = Date.now()
  setWorkspaceOpen(true)
  keepAlive = setInterval(() => {
    void chrome.runtime.getPlatformInfo().catch(() => {})
    if (!ctl.signal.aborted && isStuck(lastSignOfLife, Date.now())) {
      void log('error', `The run showed no progress for ${STUCK_AFTER_MS / 60_000} minutes and was ended.`, 'routine')
      endRun('stuck')
      void closeWorkspace()
    }
  }, 20_000)
  running = execute(job, ctl.signal)
    .catch(async (e) => {
      // Only the bookkeeping itself can land here (storage failing).
      console.error('run bookkeeping failed', e)
      await saveJob(null).catch(() => {})
    })
    .finally(() => {
      if (keepAlive) clearInterval(keepAlive)
      keepAlive = null
      running = null
      controller = null
      setWorkspaceOpen(false)
    })
}

// Resolves with the work, or rejects with Stopped the moment the run ends.
// The work keeps unwinding on its own; its late result is ignored.
function untilEnded<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  work.catch(() => {})
  if (signal.aborted) return Promise.reject(new Stopped('stopped'))
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new Stopped('stopped'))
    signal.addEventListener('abort', onAbort, { once: true })
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', onAbort))
  })
}

async function execute(job: RunJob, signal: AbortSignal): Promise<void> {
  const settings = await getSettings()
  // Once the run has ended, a step still unwinding must not write the job
  // back: saving throws Stopped instead.
  const ended = () => {
    if (signal.aborted) throw new Stopped('stopped')
  }
  const ctx: StepContext = {
    job,
    settings,
    signal,
    alive: () => {
      lastSignOfLife = Date.now()
    },
    status: async (text) => {
      ended()
      lastSignOfLife = Date.now()
      job.status = text
      job.heartbeatAt = Date.now()
      await saveJob(job)
    },
    save: async () => {
      ended()
      lastSignOfLife = Date.now()
      job.heartbeatAt = Date.now()
      await saveJob(job)
    },
  }
  let outcome: Outcome = 'finished'
  let crash: unknown = null

  try {
    for (;;) {
      while (job.queue.length) {
        ended()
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
            const outcome = await untilEnded(STEPS[step](ctx), signal)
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
          outcome = 'aborted'
          for (const rest of job.queue) job.results.push({ step: rest, status: 'skipped', note: 'Rewards could not be read', at: Date.now() })
          job.queue = []
          await log('warn', 'Stopped early: Rewards could not be read. Check that this browser profile is signed in to bing.com.', 'routine')
        }
      }
      if (outcome === 'aborted') break

      // Recovery: a full routine re-reads the account once at the end and
      // retries enabled steps that are provably unfinished.
      if (job.trigger === 'prowl' || job.force || !settings.steps.stats) break
      await ctx.status('Final check of today\'s progress')
      let stats
      try {
        stats = await untilEnded(readStats('full', settings.workWindow), signal)
      } catch (e) {
        if (e instanceof Stopped || signal.aborted) throw e
        await log('warn', `Final check failed: ${friendlyError(e)}`, 'routine')
        break
      }
      const retry = recoverySteps(settings, stats, job.recoveryRound, job.recoveryOpen ?? null)
      if (!retry.length) break
      job.recoveryOpen = retry.length
      job.recoveryRound++
      job.queue = retry
      await log('info', `Recovery round ${job.recoveryRound}: retrying ${retry.map((s) => STEP_LABEL[s]).join(', ')}.`, 'routine')
    }
  } catch (e) {
    if (e instanceof Stopped || signal.aborted) {
      outcome = 'stopped'
      if (job.current) job.results.push({ step: job.current, status: 'stopped', note: 'stopped', at: Date.now() })
    } else {
      // A bug or a browser API failing: end the run cleanly instead of
      // leaving it persisted (and "running") with no runner.
      outcome = 'crashed'
      crash = e
      console.error('run crashed', e)
      if (job.current) job.results.push({ step: job.current, status: 'failed', note: friendlyError(e), at: Date.now() })
    }
  } finally {
    setWorkspaceOpen(false)
    await closeWorkspace()
  }

  await finish(job, outcome, crash)
}

const STATUS: Record<Outcome, string> = { finished: 'Finished', aborted: 'Finished', stopped: 'Stopped', crashed: 'Crashed' }

async function finish(job: RunJob, outcome: Outcome, crash: unknown): Promise<void> {
  const fullRoutine = !job.force && job.trigger !== 'prowl'
  const patch: Partial<ScheduleState> = {}
  if (outcome === 'finished' && fullRoutine) patch.lastRunDay = localDayKey()
  if (job.trigger === 'prowl') {
    const settings = await getSettings()
    patch.nextProwlAt = settings.prowlEnabled ? nextProwlAt(settings, Date.now()) : null
  }
  if (Object.keys(patch).length) await patchSchedule(patch)

  job.current = null
  job.status = endReason === 'stuck' ? 'Ended' : STATUS[outcome]
  await setLocal(KEYS.lastJob, { ...job, heartbeatAt: Date.now() })
  await saveJob(null)
  const failed = job.results.filter((r) => r.status === 'failed').length
  const minutes = Math.round((Date.now() - job.startedAt) / 60000)
  if (outcome === 'stopped') {
    // The watchdog and a closed window already said why.
    if (endReason !== 'stuck' && endReason !== 'closed') await log('warn', 'Stopped.', 'routine')
  } else if (outcome === 'crashed') {
    await log('error', `The run ended on an error after ${minutes} min: ${friendlyError(crash)}`, 'routine')
  } else {
    await log(failed ? 'warn' : 'ok', `Finished in ${minutes} min${failed ? `, ${failed} step(s) failed` : ''}.`, 'routine')
  }
  // The summary is for the daily routine; single steps pressed by hand and
  // prowl rounds finish quietly.
  if (fullRoutine && outcome !== 'stopped') await notifyFinished(job, await lastStats())
}
