// The pause popover above the Run button (WP2). Skeleton: the contract and the
// markup hooks; the open/close state machine, hover bridge, long-press and
// Esc handling are WP2's job (see oreo-build-plan-B.md section 2b).
// Messages already exist: PAUSE_ACTIVITY / RESUME_ACTIVITY (and cancel-pause).
export type PauseUiState = 'running' | 'pausing' | 'paused' | 'resuming'

export interface PausePopoverProps {
  state: PauseUiState
  onPause: () => void
  onResume: () => void
  onCancelPause: () => void
}

export function PausePopover({ state, onPause, onResume, onCancelPause }: PausePopoverProps) {
  const label = state === 'running' ? 'Pause run' : state === 'pausing' ? 'Cancel pause' : state === 'paused' ? 'Resume run' : 'Checking progress…'
  const act = state === 'running' ? onPause : state === 'pausing' ? onCancelPause : onResume
  return (
    <div className="pause-pop" role="group" aria-label="Run controls" data-state={state}>
      <button type="button" className="pause-pop__btn" aria-label={label} disabled={state === 'resuming'} onClick={act}>
        {label}
      </button>
    </div>
  )
}
