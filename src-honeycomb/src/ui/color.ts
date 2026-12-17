// Colour arithmetic for the user's accent. The accent is any colour the user
// picks, so the readable variants are computed rather than assumed: the text
// on an accent-filled button, and an "ink" version of the accent that is dark
// enough (light theme) or light enough (dark theme) to pass WCAG AA as text.
// Pure on purpose: the tests import it directly.

export type Rgb = [number, number, number]

export function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim())
  if (!m) return null
  const n = parseInt(m[1], 16)
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255]
}

export function toHex([r, g, b]: Rgb): string {
  return '#' + [r, g, b].map((c) => Math.round(Math.min(255, Math.max(0, c))).toString(16).padStart(2, '0')).join('')
}

// WCAG 2 relative luminance.
export function luminance(hex: string): number {
  const rgb = parseHex(hex)
  if (!rgb) return 0
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4
  })
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function contrast(a: string, b: string): number {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

// Straight sRGB mix: t = 0 gives a, t = 1 gives b.
export function mix(a: string, b: string, t: number): string {
  const x = parseHex(a) ?? [0, 0, 0]
  const y = parseHex(b) ?? [0, 0, 0]
  return toHex([0, 1, 2].map((i) => x[i] + (y[i] - x[i]) * t) as Rgb)
}

// The text colour for a fill: whichever of the two candidates reads better.
export function textOn(fill: string, dark: string, light: string): string {
  return contrast(fill, dark) >= contrast(fill, light) ? dark : light
}

const worst = (color: string, backgrounds: readonly string[]): number =>
  Math.min(...backgrounds.map((bg) => contrast(color, bg)))

// The accent moved toward `toward` (the theme's ink) just far enough to reach
// `target` contrast against every background. Returns the accent itself when
// it already passes.
export function inkFor(accent: string, backgrounds: readonly string[], toward: string, target = 4.5): string {
  if (worst(accent, backgrounds) >= target) return accent
  for (let step = 1; step < 20; step++) {
    const candidate = mix(accent, toward, step / 20)
    if (worst(candidate, backgrounds) >= target) return candidate
  }
  return toward
}

export interface AccentTokens {
  accent: string // fills that carry no text: bars, comb cells, switches
  fill: string // fills that carry text (buttons): the accent, nudged if needed
  onAccent: string // text and icons on `fill`
  inkLight: string // the accent as text on the light theme's surfaces
  inkDark: string // the accent as text on the dark theme's surfaces
  tintLight: string // a half-full comb cell on the light theme; ink text stays AA
  tintDark: string // the same on the dark theme
  barLight: string // chart bars on the light theme: at least 3:1 against its surfaces
  barDark: string // the same on the dark theme
}

// The accent mixed into `base` at `share`, backed off toward `base` until
// `ink` reads on it at AA.
export function tintFor(accent: string, base: string, ink: string, share = 0.5): string {
  for (let t = share; t > 0; t -= 0.05) {
    const candidate = mix(base, accent, t)
    if (contrast(candidate, ink) >= 4.5) return candidate
  }
  return base
}

// The surfaces text sits on in each theme; they mirror style.css.
export const SURFACES = {
  light: { backgrounds: ['#ffffff', '#fff6dc', '#faf7f0'], ink: '#2a1f14' },
  dark: { backgrounds: ['#16110b', '#201910', '#2a2012'], ink: '#f5ecdd' },
} as const

export const HONEY = '#f2a20c'
const ON_DARK = '#22170a'
const ON_LIGHT = '#ffffff'

export function accentTokens(accent: string): AccentTokens {
  const safe = parseHex(accent) ? accent.trim().toLowerCase().replace(/^#?/, '#') : HONEY
  const onAccent = textOn(safe, ON_DARK, ON_LIGHT)
  // A mid-tone accent can fail with both text colours; darken (or lighten)
  // the button fill, away from its text, until the label passes AA.
  const fill = inkFor(safe, [onAccent], onAccent === ON_LIGHT ? '#000000' : '#ffffff')
  return {
    accent: safe,
    fill,
    onAccent,
    inkLight: inkFor(safe, SURFACES.light.backgrounds, SURFACES.light.ink),
    inkDark: inkFor(safe, SURFACES.dark.backgrounds, SURFACES.dark.ink),
    tintLight: tintFor(safe, SURFACES.light.backgrounds[0], SURFACES.light.ink, 0.45),
    tintDark: tintFor(safe, SURFACES.dark.backgrounds[0], SURFACES.dark.ink, 0.5),
    barLight: inkFor(safe, SURFACES.light.backgrounds, SURFACES.light.ink, 3),
    barDark: inkFor(safe, SURFACES.dark.backgrounds, SURFACES.dark.ink, 3),
  }
}
