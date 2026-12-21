import type { ReactNode } from 'react'
import { StatusChip } from './StatusChip.tsx'
import type { StatusChipState } from './types.ts'

// The top bar: logo + name | status chip | dashboard icon | "..." menu.
// In flow (never absolute), 54px. Legacy hooks kept: .topbar, .brand-glyph,
// .brand-title, .topbar-actions.
export interface TopBarProps {
  title: string
  chip: StatusChipState
  onChip?: () => void
  /** Left slot: logo, or the Back button inside Settings / Run options. */
  lead?: ReactNode
  /** Right slot: dashboard icon, "..." menu. */
  actions?: ReactNode
  /** Developer tools row (only with the Developer Option on). */
  below?: ReactNode
}

export function TopBar({ title, chip, onChip, lead, actions, below }: TopBarProps) {
  return (
    <header className="topbar topbar--oreo">
      <div className="brand">
        {lead}
        <span className="brand-title">{title}</span>
      </div>
      <StatusChip state={chip} onClick={onChip} />
      <div className="topbar-actions">{actions}</div>
      {below}
    </header>
  )
}
