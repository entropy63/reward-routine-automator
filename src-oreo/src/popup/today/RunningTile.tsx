import type { CSSProperties } from 'react'
import type { RunState } from '../../shared/storage.ts'
import { StepList } from '../components/RunProgress.tsx'
import { TodayTile } from './TodayTile.tsx'
import { countdown, stripCells } from './model.ts'
import type { RunView } from './model.ts'

// "Searching now": tile 1 while a run is live. N / total, +X pts this run,
// a cell strip (scaleX per cell), the next-search countdown and the current
// query. A routine shows its step list instead (plus the search line when a
// batch is inside it). Paused/pausing show the state and a Resume button.
export interface RunningTileProps {
  view: RunView
  runState: RunState
  now: number
  onResume?: () => void
  resuming?: boolean
}

function Strip({ done, total }: { done: number; total: number }) {
  const { cells, filled } = stripCells(done, total)
  return (
    <div className="strip" role="progressbar" aria-label="Searches this run" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} aria-valuetext={`${done} of ${total} searches`}>
      {Array.from({ length: cells }, (_, i) => <span key={i} className={`strip__cell${i < filled ? ' strip__cell--on' : ''}`} style={{ '--i': i } as CSSProperties} />)}
    </div>
  )
}

export function RunningTile({ view, runState, now, onResume, resuming }: RunningTileProps) {
  const next = view.paused || view.pausing ? null : countdown(view.nextRunAt, now)
  const title = view.paused ? 'Paused' : view.pausing ? 'Pausing…' : view.kind === 'routine' ? (runState.activity?.label ? `Routine · ${runState.activity.label}` : 'Routine running') : 'Searching now'
  const resume = view.paused && onResume
    ? <button type="button" className="btn btn--sm btn--primary tile__act" disabled={resuming} onClick={onResume}>{resuming ? 'Checking progress…' : 'Resume'}</button> : undefined
  return (
    <TodayTile className="tile--running" title={title} action={resume} size="wide">
      <div className="running" aria-live="polite">
        {view.kind === 'routine' && <StepList runState={runState} />}
        {view.total > 0 && <div className="running__row">
          <div className="running__count"><strong className="tile__big">{view.done}</strong><span className="running__of">/ {view.total}</span>
            {view.pointsThisRun != null && view.pointsThisRun > 0 && <span className="delta delta--up">+{view.pointsThisRun} pts this run</span>}</div>
          <div className="running__side">
            <Strip done={view.done} total={view.total} />
            <p className="running__next">
              {view.pausing ? 'Pausing after the current action' : view.paused ? 'Paused, ready to resume' : next ? <><b>{next}</b> next</> : 'Searching…'}
              {view.query && !view.paused && <> · <span className="running__q">“{view.query}”</span></>}
            </p>
          </div>
        </div>}
      </div>
    </TodayTile>
  )
}
