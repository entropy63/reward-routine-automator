// Pure rules for the run engine: what a (re)started worker does with a run it
// finds persisted, and when a running job has stopped making progress. No
// chrome.* here, so every rule is covered by node tests.

// An interrupted run older than this is dropped, not resumed.
export const MAX_JOB_AGE_MS = 30 * 60_000
// A run whose worker keeps dying on it is dropped after this many resumes.
export const MAX_RESUMES = 5
// A running job that has not saved any progress for this long is stuck
// (a page call or a browser API that never answered) and is ended.
export const STUCK_AFTER_MS = 10 * 60_000

export interface PersistedRun {
  heartbeatAt: number
  session?: string | null // the browser session that started it
  resumes?: number
}

// What to do with a persisted run that no runner in this worker owns. An
// extension has one service worker instance at a time, so a run without a
// local runner is always an orphan: its worker was stopped or crashed.
export type ResumeVerdict =
  | 'none' // nothing persisted
  | 'resume' // pick it up where it stopped
  | 'tooOld' // interrupted too long ago
  | 'otherSession' // started before the browser or the extension restarted
  | 'tooManyResumes' // its workers keep dying on it

export function resumeVerdict(job: PersistedRun | null | undefined, now: number, session: string | null): ResumeVerdict {
  if (!job) return 'none'
  // The browser (or the extension) restarted mid-run: the run's window went
  // with it, and a run that restarts by itself without the startup
  // countdown would surprise.
  if (job.session && session && job.session !== session) return 'otherSession'
  // A heartbeat from the future means the clock was set back: its age is
  // unknown, so it resumes rather than blocking new runs.
  if (now - job.heartbeatAt > MAX_JOB_AGE_MS) return 'tooOld'
  if ((job.resumes ?? 0) >= MAX_RESUMES) return 'tooManyResumes'
  return 'resume'
}

export const DROP_NOTE: Record<Exclude<ResumeVerdict, 'none' | 'resume'>, string> = {
  tooOld: 'An interrupted run was too old to resume and was dropped.',
  otherSession: 'The last run was interrupted when the browser or the extension restarted; it was not resumed.',
  tooManyResumes: 'The run kept being interrupted and was dropped.',
}

// A running job is stuck when it has not saved progress for STUCK_AFTER_MS.
export function isStuck(lastProgressAt: number, now: number): boolean {
  return now - lastProgressAt >= STUCK_AFTER_MS
}
