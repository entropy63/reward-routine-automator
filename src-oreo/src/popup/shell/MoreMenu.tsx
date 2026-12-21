import { useEffect, useId, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { MoreIcon } from '../components/icons.tsx'

// The "..." menu: a small popup menu (role=menu) that holds what no longer has
// its own icon: Bing Rewards link, Run options, Customize widgets, Refresh stats,
// and the Developer tools. Keyboard: Enter/Space/ArrowDown opens, arrows move,
// Home/End jump, Esc or Tab closes (focus returns to the button).
export interface MenuItem {
  id: string
  label: string
  icon?: ReactNode
  /** Render as a link instead of a button. */
  href?: string
  onSelect?: () => void
  pressed?: boolean
  group?: string
}

export function MoreMenu({ items }: { items: MenuItem[] }) {
  const [open, setOpen] = useState(false)
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const menuId = useId()

  const focusables = () => Array.from(wrap.current?.querySelectorAll<HTMLElement>('[role="menuitem"],[role="menuitemcheckbox"]') ?? [])
  const close = (restore = true) => { setOpen(false); if (restore) button.current?.focus() }

  useEffect(() => {
    if (!open) return
    focusables()[0]?.focus()
    const onDown = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', onDown)
    return () => document.removeEventListener('pointerdown', onDown)
  }, [open])

  function onMenuKey(event: React.KeyboardEvent) {
    const list = focusables()
    const at = list.indexOf(document.activeElement as HTMLElement)
    const go = (index: number) => { event.preventDefault(); list[(index + list.length) % list.length]?.focus() }
    if (event.key === 'ArrowDown') go(at + 1)
    else if (event.key === 'ArrowUp') go(at - 1)
    else if (event.key === 'Home') go(0)
    else if (event.key === 'End') go(list.length - 1)
    else if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close() }
    else if (event.key === 'Tab') close(false)
  }

  let lastGroup: string | undefined
  return (
    <div className="more-menu" ref={wrap}>
      <button
        ref={button}
        type="button"
        className={`icon-btn${open ? ' icon-btn--on' : ''}`}
        aria-label="More"
        title="More"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={(event) => { if (event.key === 'ArrowDown' && !open) { event.preventDefault(); setOpen(true) } }}
      >
        <MoreIcon aria-hidden="true" />
      </button>
      {open && (
        <div id={menuId} className="more-menu__list" role="menu" aria-label="More" onKeyDown={onMenuKey}>
          {items.map((item) => {
            const heading = item.group && item.group !== lastGroup ? <div className="more-menu__group" role="presentation" key={`g-${item.group}`}>{item.group}</div> : null
            lastGroup = item.group
            const content = <>{item.icon}<span>{item.label}</span></>
            return (
              <div key={item.id} role="none" className="more-menu__row">
                {heading}
                {item.href ? (
                  <a role="menuitem" className="more-menu__item" href={item.href} target="_blank" rel="noopener noreferrer" data-no-escape
                    onClick={() => setOpen(false)}>{content}</a>
                ) : (
                  <button type="button" className="more-menu__item" role={item.pressed === undefined ? 'menuitem' : 'menuitemcheckbox'}
                    aria-checked={item.pressed} data-no-escape onClick={() => { setOpen(false); item.onSelect?.() }}>{content}</button>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}
