import { useRef } from 'react'
import type { CSSProperties } from 'react'
import type { RunState } from '../../shared/storage.ts'
import { STEP_LABEL } from '../../shared/settings.ts'
import type { StepId } from '../../shared/settings.ts'

// Run-view progress: a bar for the live search batch and a step list for the
// routine. Both are display-only reads of runState — no new state is stored.
// The bar's fill is a transform (scaleX from --p), never a width, so it moves
// on the compositor with no layout; see popup.css ".run-bar".

// The batch only knows how many searches REMAIN, not how many it began with.
// The biggest `remaining` seen for this batch run is the best available total,
// so the fill is 1 - remaining/peak. It resets when a new batch (runId) starts.
export function BatchBar({ runState }: { runState: RunState }) {
  const peak = useRef<{ runId: number; max: number }>({ runId: -1, max: 0 })
  const batch = runState.batch
  if (!batch) return null
  if (peak.current.runId !== batch.runId) peak.current = { runId: batch.runId, max: batch.remaining }
  peak.current.max = Math.max(peak.current.max, batch.remaining)
  const total = Math.max(1, peak.current.max)
  const done = Math.max(0, total - batch.remaining)
  return (
    <div className="run-bar-wrap">
      <div
        className="run-bar"
        role="progressbar"
        aria-label="Search batch progress"
        aria-valuemin={0}
        aria-valuemax={total}
        aria-valuenow={done}
      >
        <span className="run-bar-fill" style={{ '--p': done / total } as CSSProperties} />
      </div>
      <span className="run-bar-text">{done} of {total} searches</span>
    </div>
  )
}

// The routine's steps in order: done, the one running now (the head of
// pendingSteps), and waiting. `enabledSteps` is the queue the routine began
// with; an older stored routine without it simply shows no list.
export function StepList({ runState }: { runState: RunState }) {
  const routine = runState.routine
  const queue = routine?.enabledSteps
  if (!routine || !queue || queue.length === 0) return null
  const pending = routine.pendingSteps
  return (
    <ol className="run-steps" aria-label="Routine steps">
      {queue.map((id, i) => {
        const state = pending[0] === id ? 'running' : pending.includes(id) ? 'waiting' : 'done'
        return (
          <li key={id} className={`run-step run-step--${state}`} style={{ '--i': i } as CSSProperties}>
            <span className="run-step-mark" aria-hidden="true" />
            <span className="run-step-label">{STEP_LABEL[id as StepId] ?? id}</span>
            <span className="run-step-state">{state === 'done' ? 'Done' : state === 'running' ? 'Running' : 'Next'}</span>
            {state === 'running' && <span className="run-step-trace" aria-hidden="true" />}
          </li>
        )
      })}
    </ol>
  )
}
