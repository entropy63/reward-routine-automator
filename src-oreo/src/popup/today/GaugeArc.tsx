// Half-circle goal gauge (WP3): replaces GoalBar's bar look. Gradient stroke,
// stroke-dashoffset transition (--p, 0..1). Text equivalents stay visible
// (percent + "N to go") for a11y. Skeleton: static arc, no data wiring.
export function GaugeArc({ value, label }: { value: number; label?: string }) {
  const p = Math.max(0, Math.min(1, value))
  const length = Math.PI * 40
  return (
    <svg className="gauge-arc" viewBox="0 0 100 56" role="img" aria-label={label ?? `${Math.round(p * 100)}%`} style={{ ['--p' as string]: p }}>
      <defs>
        <linearGradient id="gauge-grad" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="var(--accent)" />
          <stop offset="1" stopColor="var(--accent-2)" />
        </linearGradient>
      </defs>
      <path className="gauge-arc__track" d="M10 50 A40 40 0 0 1 90 50" fill="none" strokeWidth="8" strokeLinecap="round" />
      <path
        className="gauge-arc__fill"
        d="M10 50 A40 40 0 0 1 90 50"
        fill="none"
        strokeWidth="8"
        strokeLinecap="round"
        stroke="url(#gauge-grad)"
        strokeDasharray={length}
        strokeDashoffset={length * (1 - p)}
      />
    </svg>
  )
}
