import type { ReactNode } from 'react'

// One line of what is missing, plus (optionally) one action that fixes it.
// Used by Redeem, Activity and the redeem browser so every empty state looks
// and reads the same. `tone="error"` is for "could not" states that need a person.
export function EmptyState({
  title,
  hint,
  action,
  tone = 'empty',
}: {
  title: string
  hint?: string
  action?: ReactNode
  tone?: 'empty' | 'error'
}) {
  return (
    <div className={`oreo-empty oreo-empty--${tone}`} role={tone === 'error' ? 'alert' : undefined}>
      <p className="oreo-empty-title" dir="auto">{title}</p>
      {hint && <p className="oreo-empty-hint muted" dir="auto">{hint}</p>}
      {action}
    </div>
  )
}

// A tile-shaped placeholder while a read is in flight (shimmer is CSS, motion-gated).
export function Skeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="oreo-skel" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => <span key={i} className="oreo-skel-row" style={{ ['--i' as string]: i }} />)}
    </div>
  )
}
