// A tiny DOM helper and the shared bits both pages use. No framework: the two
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

export function relativeTime(at: number, now = Date.now()): string {
  const s = Math.round((now - at) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const hr = Math.round(m / 60)
  if (hr < 24) return `${hr} h ago`
  return new Date(at).toLocaleDateString()
}

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

export function applyTheme(appearance: 'system' | 'light' | 'dark', accent: string): void {
  const root = document.documentElement
  root.dataset.theme = appearance
  root.style.setProperty('--accent', accent)
}

// Re-renders whenever any of the watched storage keys change.
export function watchStorage(keys: string[], render: () => void): void {
  chrome.storage.onChanged.addListener((changes) => {
    if (Object.keys(changes).some((k) => keys.includes(k))) render()
  })
}

export function progressBar(fraction: number, label: string): HTMLElement {
  const pct = Math.max(0, Math.min(100, Math.round(fraction * 100)))
  return h('div', { class: 'bar', role: 'progressbar', 'aria-valuenow': pct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': label },
    h('div', { class: 'bar-fill', style: `width:${pct}%` }))
}
