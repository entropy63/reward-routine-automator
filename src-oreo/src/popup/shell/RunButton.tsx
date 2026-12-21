import type { ButtonHTMLAttributes, Ref } from 'react'
import { PlayIcon, StopIcon } from '../components/icons.tsx'
import type { RunMode } from './types.ts'

// The centre dock button: gradient rounded square, 56x56. Idle = Play (run the
// routine), running = red Stop with a progress ring and an "N left" badge,
// paused = amber Play that resumes, ring frozen. Purely presentational: <RunControl/> owns the
// click rules and the pause popover. Names the tests expect: "Run the routine"
// / "Stop run".
export interface RunButtonProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  mode: RunMode
  /** 0..1 progress of the current run; drives the ring. */
  progress?: number
  /** Searches (or steps) left, shown as a badge while a run is on. */
  left?: number
  ref?: Ref<HTMLButtonElement>
}

export function RunButton({ mode, progress = 0, left, ref, ...rest }: RunButtonProps) {
  const active = mode !== 'idle'
  const paused = mode === 'paused' || mode === 'resuming'
  return (
    <button
      type="button"
      ref={ref}
      className="run-btn"
      data-mode={mode}
      aria-label={paused ? 'Resume run' : active ? 'Stop run' : 'Run the routine'}
      title={paused ? 'Resume run (hover for Stop)' : active ? 'Stop run' : 'Run the routine'}
      {...rest}
    >
      {active && (
        <svg className="run-btn__ring" viewBox="0 0 64 64" aria-hidden="true" focusable="false">
          <rect className="run-btn__track" x="3" y="3" width="58" height="58" rx="20" pathLength="1" />
          <rect className="run-btn__bar" x="3" y="3" width="58" height="58" rx="20" pathLength="1" style={{ strokeDashoffset: 1 - progress }} />
        </svg>
      )}
      <span className="run-btn__glyph">{active && !paused ? <StopIcon aria-hidden="true" /> : <PlayIcon aria-hidden="true" />}</span>
      {left != null && active && <span className="run-btn__badge" aria-hidden="true">{left} left</span>}
    </button>
  )
}
