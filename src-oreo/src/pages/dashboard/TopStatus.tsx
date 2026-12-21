import type { ReactNode } from 'react'
import { BrandMark } from '../../popup/components/BrandMark.tsx'
import { StatusChip } from '../../popup/shell/StatusChip.tsx'
import type { StatusChipState } from '../../popup/shell/types.ts'
import type { RunState } from '../../shared/storage.ts'

// Dashboard top bar (WP5): the popup's identity at full width. Logo + "Oreo",
// the SAME status chip the popup shows (so live state reads identically), the
// available-points chip, and a slot for the Rewards link. The edit bar and the
// gear stay fixed-position overlays on the bar's right edge (they belong to
// the grid / page wiring), so the bar reserves that room with padding.

/** The chip's read of "what is running now", from the run-state doc. Mirrors
 *  the popup's own mapping so the two surfaces never disagree. */
export function dashStatus(rs: RunState): StatusChipState {
  if (rs.pause) {
    const paused = Boolean(rs.pause.effectiveAt)
    return { text: paused ? 'Paused' : 'Pausing…', live: !paused, paused }
  }
  if (rs.batch) return { text: `Searching · ${rs.batch.remaining} left`, live: true }
  if (rs.routine) return { text: 'Routine running', live: true }
  if (rs.activity) return { text: rs.activity.label, live: true }
  return { text: 'Idle', live: false }
}

export function TopStatus({ state, points, children }: { state: StatusChipState; points?: string | null; children?: ReactNode }) {
  return (
    <header className="dash-topstatus">
      <span className="dash-brand">
        <BrandMark size={28} className="dash-brand__logo" />
        <span className="dash-brand__name">Oreo</span>
      </span>
      {/* role=status: a run starting/pausing is announced once, politely. */}
      <span className="dash-topstatus__chip" role="status" aria-live="polite">
        <StatusChip state={state} />
      </span>
      {points != null && (
        <span className="dash-points-chip" title="Available Microsoft Rewards points">
          <span className="dash-points-chip__label">Points</span>
          <span className="dash-points-chip__value">{points}</span>
        </span>
      )}
      {children}
    </header>
  )
}
