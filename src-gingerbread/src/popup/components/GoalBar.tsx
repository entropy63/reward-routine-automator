import type { CSSProperties } from 'react'
import { formatNumber } from '../lib/format.ts'

// The points goal bar: fill = balance/target, with the pair and an ETA below.
// The ETA comes from pure/history (trendPerDay → goalDaysRemaining), so a
// negative or flat trend honestly says it can't estimate rather than lying.
export function GoalBar({
  balance,
  target,
  daysRemaining,
  label,
}: {
  balance: number | null
  target: number
  daysRemaining: number | null
  /** Kept for callers; motion is now gated by [data-motion] in CSS. */
  animate?: boolean
  // The saved Redeem card's name, when the goal is a card rather than a number.
  label?: string
}) {
  const pct = balance != null && target > 0 ? Math.max(0, Math.min(1, balance / target)) : 0
  const reached = balance != null && balance >= target

  return (
    <div className="goal">
      {label && <div className="goal-label" title={label}>{label}</div>}
      <div className="goal-track">
        {/* Fill is a transform (scaleX from --p), not a width — see popup.css
            ".goal-fill". Motion is gated by [data-motion] on the app root. */}
        <span className="goal-fill" style={{ '--p': pct } as CSSProperties} />
      </div>
      <div className="goal-meta">
        <span className="goal-nums">
          {balance != null ? formatNumber(balance) : '—'} / {formatNumber(target)}
        </span>
        <span className="goal-eta">
          {reached
            ? 'Goal reached 🎉'
            : daysRemaining != null
              ? `~${daysRemaining} day${daysRemaining === 1 ? '' : 's'} to go`
              : 'Earn a few days to set a pace'}
        </span>
      </div>
    </div>
  )
}
