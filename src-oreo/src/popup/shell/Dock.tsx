import type { ReactNode } from 'react'
import type { DockTab, DockTabId } from './types.ts'

// The bottom dock (WP2): Today | Redeem | RUN | Activity | Settings, in flow
// (never absolute), 66px high. Skeleton: renders tabs around a centre slot.
// Keep legacy hooks the tests use: .tabbar and .tab / .tab.active, plus the
// accessible names Today, Redeem, Activity, Settings. Arrow-key roving and
// aria-current are WP2's job.
export interface DockProps {
  tabs: DockTab[]
  active: DockTabId
  onSelect: (id: DockTabId) => void
  /** The centre <RunButton/> (+ <PausePopover/>). */
  centre: ReactNode
}

export function Dock({ tabs, active, onSelect, centre }: DockProps) {
  const half = Math.ceil(tabs.length / 2)
  const render = (tab: DockTab) => (
    <button
      key={tab.id}
      type="button"
      className={`tab${tab.id === active ? ' active' : ''}`}
      aria-label={tab.ariaLabel ?? tab.label}
      aria-current={tab.id === active ? 'page' : undefined}
      onClick={() => onSelect(tab.id)}
    >
      <span className="tab-label">{tab.label}</span>
    </button>
  )
  return (
    <nav className="tabbar dock" aria-label="Main">
      {tabs.slice(0, half).map(render)}
      <div className="dock__centre">{centre}</div>
      {tabs.slice(half).map(render)}
    </nav>
  )
}
