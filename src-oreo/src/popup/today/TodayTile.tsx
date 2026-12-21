import type { ReactNode } from 'react'

// Solid tile shell for the Today bento. 18px radius (--r-tile), --surface fill.
// size = 'wide' (full row) | 'half' (two per row in the 2-col grid). Carries
// the legacy `card` class so older selectors (ui-smoke's `.card`) still match.
export interface TodayTileProps {
  title?: ReactNode
  action?: ReactNode
  size?: 'wide' | 'half'
  children: ReactNode
  className?: string
  /** Accessible name when the title is not plain text. */
  label?: string
}

export function TodayTile({ title, action, size = 'wide', children, className, label }: TodayTileProps) {
  return (
    <section className={`card tile tile--${size}${className ? ` ${className}` : ''}`} aria-label={label}>
      {(title || action) && (
        <header className="tile__head">
          {title ? <h2 className="tile__title">{title}</h2> : <span />}
          {action}
        </header>
      )}
      {children}
    </section>
  )
}
