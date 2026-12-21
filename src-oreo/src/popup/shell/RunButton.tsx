import { PlayIcon, StopIcon } from '../components/icons.tsx'
import type { RunMode } from './types.ts'

// The centre dock button (WP2): gradient rounded square, 56x56. Idle = Play
// (RUN_FULL_ROUTINE), running = red Stop, paused = amber Resume-ready look.
// Skeleton: static markup + the contract. WP2 adds: progress ring (--p),
// count badge, hover/focus/long-press wiring to <PausePopover/>, aria-expanded.
// Names the tests expect: "Run the routine" / "Stop run".
export interface RunButtonProps {
  mode: RunMode
  /** 0..1 progress of the current run; drives the ring via --p. */
  progress?: number
  /** Searches left, shown as a badge while a batch runs. */
  left?: number
  onRun: () => void
  onStop: () => void
}

export function RunButton({ mode, progress = 0, left, onRun, onStop }: RunButtonProps) {
  const active = mode !== 'idle'
  return (
    <button
      type="button"
      className="run-btn"
      data-mode={mode}
      style={{ ['--p' as string]: progress }}
      aria-label={active ? 'Stop run' : 'Run the routine'}
      onClick={active ? onStop : onRun}
    >
      {active ? <StopIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}
      {left != null && active && <span className="run-btn__badge">{left}</span>}
    </button>
  )
}
