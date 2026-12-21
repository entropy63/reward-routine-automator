import type { ReactNode } from 'react'

// Solid tile shell for the Today bento (WP3). 18px radius (--r-tile), --surface
// fill, size = 'wide' (full row) | 'half' (two per row in the 2-col grid).
// Skeleton only: the existing <Card/> keeps working until WP3 swaps it in.
export interface TodayTileProps {
  title?: ReactNode
  action?: ReactNode
  size?: 'wide' | 'half'
  children: ReactNode
  className?: string
}

export function TodayTile({ title, action, size = 'wide', children, className }: TodayTileProps) {
  return (
    <section className={`tile tile--${size}${className ? ` ${className}` : ''}`}>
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
