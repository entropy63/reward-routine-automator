import type { ReactNode } from 'react'
import { StatusChip } from './StatusChip.tsx'
import type { StatusChipState } from './types.ts'

// The top bar (WP2): logo + name | status chip | dashboard icon | "..." menu.
// Skeleton: renders the frame and slots only. Keep the legacy class names the
// UI tests use (.topbar, .brand-glyph) and the accessible names (Back, Settings,
// Open the dashboard, Customize widgets) when wiring it into App.tsx.
export interface TopBarProps {
  title: string
  chip: StatusChipState
  /** Left slot: logo, or the Back button inside Settings. */
  lead?: ReactNode
  /** Right slot: dashboard icon, "..." menu. */
  actions?: ReactNode
}

export function TopBar({ title, chip, lead, actions }: TopBarProps) {
  return (
    <header className="topbar topbar--oreo">
      <div className="brand">
        {lead}
        <span className="brand-title">{title}</span>
      </div>
      <StatusChip state={chip} />
      <div className="topbar-actions">{actions}</div>
    </header>
  )
}
