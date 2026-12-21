import type { RunState } from '../../shared/storage.ts'
import type { PauseUiState, RunMode, StatusChipState } from './types.ts'

// Pure state logic for the Run button, status chip and pause popover (WP2).
// No React, no timers: the components feed these functions and own the effects,
// so every rule is unit-tested in tests/run-button.test.ts.

export const POPOVER_OPEN_MS = 150
export const POPOVER_CLOSE_MS = 250
export const TOUCH_AUTOCLOSE_MS = 4000
export const LONG_PRESS_MS = 450

const pausable = (rs: RunState) => Boolean(rs.batch || rs.routine)

/** idle | running | pausing | paused | resuming. `resuming` is local UI state:
 * the user pressed Resume and the worker has not cleared the pause yet. */
export function runModeOf(rs: RunState, resuming = false): RunMode {
  if (rs.pause && pausable(rs)) {
    if (!rs.pause.effectiveAt) return 'pausing'
    return resuming ? 'resuming' : 'paused'
  }
  if (rs.batch || rs.routine || rs.activity) return 'running'
  return 'idle'
}

/** What the top-bar chip says. `error` is a command failure the person has not dismissed. */
export function chipOf(rs: RunState, error?: string | null): StatusChipState {
  if (error) return { text: 'Error', live: false, error: true }
  if (rs.pause && pausable(rs)) {
    return rs.pause.effectiveAt ? { text: 'Paused', live: false, paused: true } : { text: 'Pausing…', live: true }
  }
  if (rs.batch) return { text: `Searching · ${rs.batch.remaining} left`, live: true }
  if (rs.routine) return { text: `Routine · ${rs.routine.pendingSteps.length} left`, live: true }
  if (rs.activity) return { text: rs.activity.label, live: true }
  return { text: 'Idle', live: false }
}

/** 0..1 for the ring. A batch only stores what is left, so the caller passes the
 * biggest `remaining` it has seen in this run; a routine compares pending to enabled steps. */
export function runProgress(rs: RunState, maxRemaining: number): number {
  const clamp = (n: number) => Math.min(1, Math.max(0, n))
  if (rs.batch) return maxRemaining > 0 ? clamp(1 - rs.batch.remaining / maxRemaining) : 0
  const total = rs.routine?.enabledSteps?.length ?? 0
  if (rs.routine && total > 0) return clamp(1 - rs.routine.pendingSteps.length / total)
  return 0
}

export interface PopoverView {
  state: PauseUiState
  /** Label of the main button (also its aria-label). */
  label: string
  /** Short sentence shown under/next to it; '' when none. */
  hint: string
  /** Touch: also show the [Stop run] button. */
  stop: boolean
}

/** What a plain click on the Run button does in each mode. Paused = Play = Resume. */
export function mainClickFor(mode: RunMode): 'run' | 'stop' | 'resume' | 'none' {
  switch (mode) {
    case 'idle': return 'run'
    case 'paused': return 'resume'
    case 'resuming': return 'none'
    default: return 'stop'
  }
}

/** The popover's content, or null when there is nothing to pause (idle, or a
 * single activity: requestPause only works for a batch or a routine). */
export function popoverFor(rs: RunState, mode: RunMode, touch: boolean): PopoverView | null {
  if (!pausable(rs) || mode === 'idle') return null
  switch (mode) {
    case 'running': return { state: 'running', label: 'Pause run', hint: '', stop: touch }
    case 'pausing': return { state: 'pausing', label: 'Cancel pause', hint: 'Pausing after the current action', stop: touch }
    // Paused: the amber Play button itself resumes, so the popover offers only
    // Stop (no second Resume). Resuming keeps Stop reachable too.
    case 'paused': return { state: 'paused', label: 'Stop run', hint: 'Paused', stop: false }
    case 'resuming': return { state: 'resuming', label: 'Checking progress…', hint: 'Checking progress', stop: true }
  }
}

export interface PopoverInputs { hover: boolean; focus: boolean; touch: boolean; dismissed: boolean }

export function popoverVisible(i: PopoverInputs, available: boolean): boolean {
  return available && !i.dismissed && (i.hover || i.focus || i.touch)
}

/** How long to wait before moving from `shown` to `wanted`. Hover opens after
 * 150ms and closes after 250ms (the grace that lets the pointer cross the gap);
 * focus and touch open at once so a quick Tab never skips the Pause button;
 * Esc closes at once. */
export function popoverDelay(shown: boolean, wanted: boolean, i: PopoverInputs): number {
  if (shown === wanted) return 0
  if (wanted) return i.focus || i.touch ? 0 : POPOVER_OPEN_MS
  return i.dismissed ? 0 : POPOVER_CLOSE_MS
}

/** Alt+Shift+P: pause a batch/routine, or resume/cancel the pause. */
export function pauseCommandFor(rs: RunState): 'PAUSE_ACTIVITY' | 'RESUME_ACTIVITY' | null {
  if (!pausable(rs)) return null
  return rs.pause ? 'RESUME_ACTIVITY' : 'PAUSE_ACTIVITY'
}
