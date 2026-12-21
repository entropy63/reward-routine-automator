import type { StatusChipState } from './types.ts'

// Top-bar status chip: Idle (grey dot) / "Searching · N left" (live halo) /
// "Paused" (amber) / "Error". Shared with the dashboard (pages/dashboard/TopStatus).
// With `onClick` it is a button (the popup uses it as the "Run options" link);
// without, a plain status span, which is what the dashboard renders.
// Hooks for CSS: .status-chip, [data-live], [data-paused], [data-error], .status-chip__dot.
export function StatusChip({ state, onClick, label }: { state: StatusChipState; onClick?: () => void; label?: string }) {
  const body = (
    <>
      <span className="status-chip__dot" aria-hidden="true" />
      <span className="status-chip__text">{state.text}</span>
    </>
  )
  const attrs = { className: 'status-chip', 'data-live': state.live || undefined, 'data-paused': state.paused || undefined, 'data-error': state.error || undefined, title: state.text }
  return onClick ? (
    <button type="button" {...attrs} onClick={onClick} aria-label={label ?? `${state.text}. Open run options`}>{body}</button>
  ) : (
    <span {...attrs} role="status">{body}</span>
  )
}
