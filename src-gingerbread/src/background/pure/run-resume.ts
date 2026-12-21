// Pure decisions for "tougher runs" (6.12.0). No chrome, no storage: the
// worker modules feed these facts and act on the answer, so every rule is
// testable with plain objects.

import type { RoutineState } from '../../shared/storage.ts'

export const RESUME_MAX_AGE_MS = 30 * 60_000
export const RESUME_MAX_COUNT = 5

export type ResumeDecision =
  | { action: 'none' }                      // no routine at all
  | { action: 'wait' }                      // someone else owns it right now
  | { action: 'resume'; steps: string[] }   // run these, current step first
  | { action: 'interrupt'; reason: string } // give up resuming; go to final verification

// Honest limit: a routine's own JS stack cannot be revived, so "resume" means
// re-running the step that was in flight and everything after it. Steps that
// finished earlier are not in stepQueue and are never redone.
export function decideRoutineResume(routine: RoutineState | null | undefined, now: number): ResumeDecision {
  if (!routine) return { action: 'none' }
  if (routine.recovering || Number(routine.ownerUntilAt || 0) > now) return { action: 'wait' }
  if (!Number.isFinite(routine.startedAt) || !routine.startedAt) {
    return { action: 'interrupt', reason: 'The run has no start time, so it was not resumed.' }
  }
  if (now - routine.startedAt > RESUME_MAX_AGE_MS) {
    return { action: 'interrupt', reason: 'The run was older than 30 minutes, so it was not resumed.' }
  }
  if ((routine.resumeCount || 0) >= RESUME_MAX_COUNT) {
    return { action: 'interrupt', reason: 'The run was already resumed 5 times, so it was not resumed again.' }
  }
  const steps = (routine.stepQueue || []).filter(id => typeof id === 'string')
  if (!steps.length) return { action: 'interrupt', reason: 'No unfinished steps were saved, so there was nothing to resume.' }
  return { action: 'resume', steps }
}

// Closing the window the run works in is a Stop. Not when the run closed it
// itself (windows it created and removes on purpose).
export function decideWindowClose(
  removedWindowId: number,
  runWindowId: number | null | undefined,
  selfClosing: ReadonlySet<number>,
): 'stop' | 'ignore' {
  if (runWindowId == null || removedWindowId !== runWindowId) return 'ignore'
  if (selfClosing.has(removedWindowId)) return 'ignore'
  return 'stop'
}

// Muted: a routine tab must never make noise. autoDiscardable:false: Chrome's
// Memory Saver may otherwise discard a background tab mid-run.
export const ROUTINE_TAB_HOLD = { muted: true, autoDiscardable: false } as const
export const ROUTINE_TAB_RELEASE = { muted: false, autoDiscardable: true } as const
