// A tiny DOM helper and the bits both pages share. No framework: the two
// pages are small, and every byte here loads each time the popup opens.

type Child = Node | string | number | null | undefined | false
type Attrs = Record<string, unknown> & { class?: string; style?: string }

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs | null = null, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [key, value] of Object.entries(attrs ?? {})) {
    if (value == null || value === false) continue
    if (key.startsWith('on') && typeof value === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), value as EventListener)
    } else if (key === 'class') {
      el.className = String(value)
    } else if (key in el && typeof value !== 'string') {
      ;(el as unknown as Record<string, unknown>)[key] = value
    } else {
      el.setAttribute(key, value === true ? '' : String(value))
    }
  }
  append(el, children)
  return el
}

const SVG_NS = 'http://www.w3.org/2000/svg'

export function svg(tag: string, attrs: Record<string, string | number | null | undefined> = {}, ...children: (Node | null | false | undefined)[]): SVGElement {
  const el = document.createElementNS(SVG_NS, tag)
  for (const [key, value] of Object.entries(attrs)) if (value != null) el.setAttribute(key, String(value))
  for (const c of children) if (c) el.appendChild(c)
  return el
}

function append(el: Node, children: Child[]): void {
  for (const c of children) {
    if (c == null || c === false) continue
    el.appendChild(typeof c === 'object' ? c : document.createTextNode(String(c)))
  }
}

export function mount(target: Element, ...children: Child[]): void {
  target.replaceChildren()
  append(target, children)
}

// Sets text only when it changed, so live regions announce real changes and
// the browser skips needless layout.
export function setText(el: Element, text: string): void {
  if (el.textContent !== text) el.textContent = text
}

// ---- icons ------------------------------------------------------------------
// 24-unit stroke icons, drawn for this extension.

const ICONS = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke-linejoin="round"/>',
  stop: '<rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/>',
  refresh: '<path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3"/><path d="M19.5 4.5v4.5H15"/>',
  external: '<path d="M14 4.5h5.5V10"/><path d="M19.5 4.5 11 13"/><path d="M18 14.5v4a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 4 18.5v-11A1.5 1.5 0 0 1 5.5 6h4"/>',
  panel: '<path d="M12 3.2 19.6 7.6v8.8L12 20.8l-7.6-4.4V7.6z"/><path d="M12 8.6 15 10.3v3.4L12 15.4l-3-1.7v-3.4z"/>',
  check: '<path d="m5.5 12.5 4 4 9-9"/>',
  minus: '<path d="M7 12h10"/>',
  cross: '<path d="m7.5 7.5 9 9m0-9-9 9"/>',
  pause: '<path d="M9 7v10M15 7v10"/>',
  dot: '<circle cx="12" cy="12" r="3" fill="currentColor" stroke="none"/>',
  ring: '<circle cx="12" cy="12" r="4.5"/>',
  up: '<path d="M12 18.5v-13m-5.5 5.5L12 5.5l5.5 5.5"/>',
  down: '<path d="M12 5.5v13m-5.5-5.5 5.5 5.5 5.5-5.5"/>',
  alert: '<path d="M12 4 21 19.5H3z" stroke-linejoin="round"/><path d="M12 10v4.5"/><path d="M12 17.2v.1"/>',
  info: '<circle cx="12" cy="12" r="8.5"/><path d="M12 11v5.5"/><path d="M12 7.8v.1"/>',
  copy: '<rect x="8.5" y="8.5" width="11" height="11" rx="1.5"/><path d="M15.5 8.5v-3A1.5 1.5 0 0 0 14 4H6a1.5 1.5 0 0 0-1.5 1.5V14A1.5 1.5 0 0 0 6 15.5h2.5"/>',
  download: '<path d="M12 4.5v10.5m-5-5 5 5 5-5"/><path d="M5 19.5h14"/>',
  upload: '<path d="M12 15V4.5m-5 5 5-5 5 5"/><path d="M5 19.5h14"/>',
  trash: '<path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 1 12.5h9l1-12.5"/>',
  undo: '<path d="M9 14.5 4.5 10 9 5.5"/><path d="M4.5 10h10a5 5 0 0 1 0 10H11"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  moon: '<path d="M19.5 14.5A8 8 0 0 1 9.5 4.5a8 8 0 1 0 10 10z"/>',
} as const

export type IconName = keyof typeof ICONS

export function icon(name: IconName, size = 16): SVGElement {
  const el = document.createElementNS(SVG_NS, 'svg')
  el.setAttribute('viewBox', '0 0 24 24')
  el.setAttribute('width', String(size))
  el.setAttribute('height', String(size))
  el.setAttribute('fill', 'none')
  el.setAttribute('stroke', 'currentColor')
  el.setAttribute('stroke-width', '2')
  el.setAttribute('stroke-linecap', 'round')
  el.setAttribute('stroke-linejoin', 'round')
  el.setAttribute('aria-hidden', 'true')
  el.setAttribute('class', `icon icon-${name}`)
  el.innerHTML = ICONS[name]
  return el
}

export function hidden(text: string): HTMLElement {
  return h('span', { class: 'visually-hidden' }, text)
}

export function progressBar(fraction: number, label: string, valueText?: string): HTMLElement {
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)))
  return h('div', {
    class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100,
    'aria-label': label, 'aria-valuetext': valueText ?? `${pct}%`,
  }, h('div', { class: 'bar-fill', style: `transform:scaleX(${pct / 100})` }))
}

// Updates a bar made by progressBar in place.
export function setProgress(bar: HTMLElement, fraction: number, valueText?: string): void {
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)))
  bar.setAttribute('aria-valuenow', String(pct))
  bar.setAttribute('aria-valuetext', valueText ?? `${pct}%`)
  const fill = bar.firstElementChild as HTMLElement | null
  if (fill) fill.style.transform = `scaleX(${pct / 100})`
}

// A button that asks for a second press before doing something that cannot
// be undone. The label says what the second press will do.
export function confirmButton(label: string, confirmLabel: string, action: () => unknown, cls = 'btn'): HTMLButtonElement {
  let armed: ReturnType<typeof setTimeout> | null = null
  const text = h('span', null, label)
  const btn = h('button', { type: 'button', class: cls }, text)
  const disarm = () => {
    if (armed) clearTimeout(armed)
    armed = null
    btn.classList.remove('armed')
    setText(text, label)
  }
  btn.addEventListener('click', () => {
    if (!armed) {
      btn.classList.add('armed')
      setText(text, confirmLabel)
      armed = setTimeout(disarm, 5000)
      return
    }
    disarm()
    void action()
  })
  btn.addEventListener('blur', disarm)
  return btn
}

// One-line toast for "Saved", "Copied" and friends.
export function flash(text: string): void {
  let el = document.getElementById('flash')
  if (!el) {
    el = h('div', { id: 'flash', class: 'flash', role: 'status' })
    document.body.append(el)
  }
  el.textContent = text
  el.classList.add('show')
  clearTimeout(Number(el.dataset.timer))
  el.dataset.timer = String(setTimeout(() => el!.classList.remove('show'), 1600))
}
