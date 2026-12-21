import { StatusChip } from '../../popup/shell/StatusChip.tsx'
import type { StatusChipState } from '../../popup/shell/types.ts'

// Dashboard top-bar status (WP5): the same chip the popup shows, so the live
// state reads identically in both. Skeleton: wraps <StatusChip/>.
export function TopStatus({ state }: { state: StatusChipState }) {
  return (
    <div className="dash-topstatus">
      <StatusChip state={state} />
    </div>
  )
}
