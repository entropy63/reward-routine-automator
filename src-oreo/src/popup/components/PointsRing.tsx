import { useId } from 'react'
import type { CSSProperties } from 'react'

// The search-points progress ring: an accent-gradient arc over a track, with
// the done/total pair (and a ✓ when complete) at its center. `done`/`total`
// come from pure/verdicts.progressPair(searchPoints), so the ring can't drift
// from the number the routine right-sizes against. The arc's stroke-dashoffset
// is set inline (final value) and eased by CSS under [data-motion='on']; the
// pair at its center is the text equivalent (the svg is decorative).
export function PointsRing({
  done,
  total,
  label,
  size = 112,
}: {
  done: number | null
  total: number | null
  label?: string
  /** Kept for callers; motion is gated by [data-motion] in CSS. */
  animate?: boolean
  size?: number
}) {
  const id = useId()
  const stroke = Math.round(size / 10)
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const pct = total && total > 0 && done != null ? Math.max(0, Math.min(1, done / total)) : 0
  const complete = total != null && done != null && total > 0 && done >= total

  return (
    <div className={`ring${complete ? ' ring--done' : ''}`} style={{ width: size, height: size, '--circ': circ, '--rs': size } as CSSProperties}>
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="var(--grad-from)" />
            <stop offset="100%" stopColor="var(--grad-to)" />
          </linearGradient>
        </defs>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--ring-track)" strokeWidth={stroke} />
        <circle className="ring-fill" cx={size / 2} cy={size / 2} r={r} fill="none" stroke={`url(#${id})`} strokeWidth={stroke} strokeLinecap="round"
          transform={`rotate(-90 ${size / 2} ${size / 2})`} strokeDasharray={circ} strokeDashoffset={circ * (1 - pct)} opacity={pct > 0 ? 1 : 0} />
      </svg>
      <div className="ring-center">
        <span className={`ring-value${`${done}/${total}`.length >= 7 && done != null && total != null ? ' ring-value--long' : ''}`}>{done != null && total != null ? `${done}/${total}` : '—'}</span>
        {label && <span className="ring-label">{complete ? '✓ complete' : label}</span>}
      </div>
    </div>
  )
}
