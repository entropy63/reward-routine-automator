// Light or dark, and the user's accent with its computed readable variants.
// The last applied theme is cached in localStorage so the next page open can
// paint in the right colours before chrome.storage answers.

import type { Appearance } from '../shared/settings.ts'
import { accentTokens } from './color.ts'

const CACHE = 'honeycomb.theme'
let applied = ''

export function applyTheme(appearance: Appearance, accent: string): void {
  const key = `${appearance}|${accent}`
  if (key === applied) return
  applied = key
  const root = document.documentElement
  root.dataset.theme = appearance
  const t = accentTokens(accent)
  root.style.setProperty('--accent', t.accent)
  root.style.setProperty('--accent-fill', t.fill)
  root.style.setProperty('--on-accent', t.onAccent)
  root.style.setProperty('--accent-ink-light', t.inkLight)
  root.style.setProperty('--accent-ink-dark', t.inkDark)
  root.style.setProperty('--accent-tint-light', t.tintLight)
  root.style.setProperty('--accent-tint-dark', t.tintDark)
  root.style.setProperty('--accent-bar-light', t.barLight)
  root.style.setProperty('--accent-bar-dark', t.barDark)
  try {
    localStorage.setItem(CACHE, JSON.stringify({ appearance, accent }))
  } catch {
    // storage full or disabled: the next open just paints with defaults first
  }
}

export function bootTheme(): void {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE) || 'null') as { appearance?: Appearance; accent?: string } | null
    if (cached?.appearance && cached.accent) applyTheme(cached.appearance, cached.accent)
  } catch {
    // a broken cache only costs the first frame
  }
}
