import type { StatusChipState } from './types.ts'

// Top-bar status chip (WP2): Idle (grey dot) / "Searching · N left" (live halo)
// / "Paused" / routine step. Shared with the dashboard via pages/dashboard/TopStatus.
// Hooks for CSS: .status-chip, [data-live], [data-paused], .status-chip__dot.
export function StatusChip({ state }: { state: StatusChipState }) {
  return (
    <span className="status-chip" data-live={state.live || undefined} data-paused={state.paused || undefined} title={state.text}>
      <span className="status-chip__dot" aria-hidden="true" />
      <span className="status-chip__text">{state.text}</span>
    </span>
  )
}
