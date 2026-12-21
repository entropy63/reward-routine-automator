import { applyGlass } from '../../theme/glass.ts'
import { useLayoutEffect } from 'react'
import type { Settings } from '../../shared/settings.ts'
import { inkFor } from '../lib/format.ts'

const HEX = /^#?[0-9a-f]{6}$/i

// Paint the theme axes onto <html>: data-appearance drives the neutral ramp
// (auto resolved here to the OS preference), data-theme the accent hue, and a
// non-empty accentColor overrides --accent inline with a matching ink. The
// backdrop knobs ride along: --bg-brightness (the .bg layer's brightness
// filter) and --tile-blur (the cards' glass blur), both read with fallbacks in
// the CSS so an unset variable is just the default look. Kept in one effect so
// the <html> attributes and inline vars never disagree.
export function useTheme(
  settings: Pick<Settings, 'appearance' | 'theme' | 'accentColor' | 'backgroundBrightness' | 'tileBlur' | 'solidTiles'>,
): void {
  const { appearance, theme, accentColor, backgroundBrightness, tileBlur, solidTiles } = settings

  useLayoutEffect(() => {
    const root = document.documentElement
    const media = window.matchMedia('(prefers-color-scheme: dark)')

    const apply = (): void => {
      root.dataset.appearance = appearance === 'auto' ? (media.matches ? 'dark' : 'light') : appearance
      root.dataset.theme = theme

      const raw = (accentColor || '').trim()
      if (HEX.test(raw)) {
        const hex = raw.startsWith('#') ? raw : `#${raw}`
        root.style.setProperty('--accent', hex)
        // One colour only: the gradient's second stop is a lighter mix of it.
        root.style.setProperty('--accent-2', `color-mix(in srgb, ${hex} 65%, #ffffff)`)
        root.style.setProperty('--accent-ink', inkFor(hex))
      } else {
        root.style.removeProperty('--accent')
        root.style.removeProperty('--accent-2')
        root.style.removeProperty('--accent-ink')
      }

      root.style.setProperty('--bg-brightness', String((backgroundBrightness || 100) / 100))
      applyGlass(root, tileBlur, solidTiles)
    }

    apply()
    // Re-resolve "auto" if the OS flips light/dark while the popup is open.
    if (appearance === 'auto') {
      media.addEventListener('change', apply)
      return () => media.removeEventListener('change', apply)
    }
  }, [appearance, theme, accentColor, backgroundBrightness, tileBlur, solidTiles])
}
