import { useId } from 'react'
import type { CSSProperties, ReactNode } from 'react'

// Half-circle goal gauge. Gradient stroke; stroke-dashoffset eases to --p (0..1)
// via CSS (see 99-oreo-motion.css, only under [data-motion='on']). The big
// percent and the "N to go" text sit in HTML over the arc and are the text
// equivalent: the svg itself is decorative.
const LENGTH = Math.PI * 40
export function GaugeArc({ value, children }: { value: number; children?: ReactNode }) {
  const p = Math.max(0, Math.min(1, Number.isFinite(value) ? value : 0))
  const id = useId()
  return (
    <div className="gauge" style={{ '--p': p, '--len': LENGTH } as CSSProperties}>
      <svg className="gauge-arc" viewBox="0 0 100 54" aria-hidden="true" focusable="false">
        <defs>
          <linearGradient id={id} x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--grad-from)" />
            <stop offset="1" stopColor="var(--grad-to)" />
          </linearGradient>
        </defs>
        <path className="gauge-arc__track" d="M10 48 A40 40 0 0 1 90 48" fill="none" strokeWidth="9" strokeLinecap="round" />
        <path className="gauge-arc__fill" d="M10 48 A40 40 0 0 1 90 48" fill="none" strokeWidth="9" strokeLinecap="round"
          stroke={`url(#${id})`} strokeDasharray={LENGTH} strokeDashoffset={LENGTH * (1 - p)} opacity={p > 0 ? 1 : 0} />
      </svg>
      {children && <div className="gauge__center">{children}</div>}
    </div>
  )
}
