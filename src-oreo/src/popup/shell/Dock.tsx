import type { ComponentType, ReactNode, SVGProps } from 'react'
import { useRef } from 'react'
import { ActivityIcon, GearIcon, GiftIcon, HomeIcon } from '../components/icons.tsx'
import type { DockTab, DockTabId } from './types.ts'

// The bottom dock: Today | Redeem | RUN | Activity | Settings, in flow (never
// absolute), --dock-h high, with the Run button standing in the centre slot.
// Legacy hooks kept for the tests: .tabbar, .tab, .tab.active, names Today /
// Redeem / Activity / Settings. aria-current="page" marks the open tab.
// Keyboard: Left/Right (mirrored in RTL), Home, End move focus between tabs
// (roving tabindex: only the open tab is in the Tab order, so Tab goes
// dock tab -> Run button -> pause popover). Enter/Space opens the focused tab.
export interface DockProps {
  tabs: DockTab[]
  /** The open dock tab, or null on a view that is not a tab (Run options). */
  active: DockTabId | null
  onSelect: (id: DockTabId) => void
  /** The centre <RunControl/>. */
  centre: ReactNode
}

const ICONS: Record<DockTabId, ComponentType<SVGProps<SVGSVGElement>>> = {
  today: HomeIcon,
  redeem: GiftIcon,
  activity: ActivityIcon,
  settings: GearIcon,
}

export function Dock({ tabs, active, onSelect, centre }: DockProps) {
  const nav = useRef<HTMLElement>(null)
  const half = Math.ceil(tabs.length / 2)
  const tabbable = active && tabs.some((t) => t.id === active) ? active : tabs[0]?.id

  function onKeyDown(event: React.KeyboardEvent) {
    const keys = ['ArrowLeft', 'ArrowRight', 'Home', 'End']
    if (!keys.includes(event.key)) return
    const buttons = Array.from(nav.current?.querySelectorAll<HTMLButtonElement>('button.tab') ?? [])
    const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
    if (at < 0) return
    const rtl = getComputedStyle(nav.current!).direction === 'rtl'
    const step = event.key === 'ArrowRight' ? (rtl ? -1 : 1) : event.key === 'ArrowLeft' ? (rtl ? 1 : -1) : 0
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? buttons.length - 1 : (at + step + buttons.length) % buttons.length
    event.preventDefault()
    buttons[next]?.focus()
  }

  const render = (tab: DockTab) => {
    const Icon = ICONS[tab.id]
    return (
      <button
        key={tab.id}
        type="button"
        className={`tab${tab.id === active ? ' active' : ''}`}
        aria-label={tab.ariaLabel ?? tab.label}
        aria-current={tab.id === active ? 'page' : undefined}
        tabIndex={tab.id === tabbable ? 0 : -1}
        onClick={() => onSelect(tab.id)}
        {...(tab.id === 'settings' ? { 'data-no-escape': true } : {})}
      >
        <span className="tab-icon"><Icon aria-hidden="true" /></span>
        <span className="tab-label">{tab.label}</span>
      </button>
    )
  }
  return (
    <nav className="tabbar dock" aria-label="Main" ref={nav} onKeyDown={onKeyDown}>
      {tabs.slice(0, half).map(render)}
      <div className="dock__centre">{centre}</div>
      {tabs.slice(half).map(render)}
    </nav>
  )
}
