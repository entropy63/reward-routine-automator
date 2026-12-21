import { StopIcon, PauseIcon } from '../components/icons.tsx'
import type { PopoverView } from './run-ui.ts'

// The small pop-up above the Run button (Ali's ask): Pause while running,
// Cancel pause while pausing, Stop run while paused (the amber Play button
// itself resumes). Pure markup: <RunControl/>
// owns hover/focus/touch timing. It is always rendered while a run can be
// paused (so aria-controls resolves) and hidden with [data-open="false"]
// (visibility:hidden, so it is out of the Tab order until it is open).
export interface PausePopoverProps {
  id: string
  view: PopoverView
  open: boolean
  onMain: () => void
  onStop: () => void
}

export function PausePopover({ id, view, open, onMain, onStop }: PausePopoverProps) {
  const Icon = view.state === 'paused' ? StopIcon : PauseIcon
  return (
    <div id={id} className="pause-pop" role="group" aria-label="Run controls" data-state={view.state} data-open={open}>
      <button type="button" className="pause-pop__btn" aria-label={view.label} title={view.hint || undefined} disabled={view.state === 'resuming'} onClick={onMain}>
        <Icon aria-hidden="true" />
        <span>{view.state === 'running' ? 'Pause' : view.state === 'paused' ? 'Stop run' : view.label}</span>
      </button>
      {view.stop && (
        <button type="button" className="pause-pop__btn pause-pop__btn--stop" aria-label="Stop run" onClick={onStop}>
          <StopIcon aria-hidden="true" />
          <span>Stop run</span>
        </button>
      )}
    </div>
  )
}
