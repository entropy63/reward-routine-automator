// The glass knob, one rule for the popup (useTheme) and the standalone pages
// (apply.ts). 8.0.1:
//  - solid tiles (default): opaque surface, no blur.
//  - glass: blur 0 is FULLY transparent (no tint at all); the tint and the blur
//    grow together up to the slider's max, so the frost is always visible.
//    Text stays readable over a busy backdrop through --tile-text-shadow.
export const GLASS_MAX_BLUR = 30
export const GLASS_MAX_TINT = 70 // % of --surface at the frosted end

export interface GlassVars {
  blur: string
  tint: string
  textShadow: string
  mode: 'solid' | 'glass'
}

export function glassVars(tileBlur: number | undefined, solidTiles: boolean | undefined): GlassVars {
  if (solidTiles !== false) return { blur: '0px', tint: 'var(--surface)', textShadow: 'none', mode: 'solid' }
  const raw = Number(tileBlur)
  const blur = Math.min(GLASS_MAX_BLUR, Math.max(0, Number.isFinite(raw) ? raw : 0))
  const alpha = Math.round((blur / GLASS_MAX_BLUR) * GLASS_MAX_TINT)
  return {
    blur: `${blur}px`,
    tint: alpha <= 0 ? 'transparent' : `color-mix(in srgb, var(--surface) ${alpha}%, transparent)`,
    // A soft halo in the page colour: legible on bright or dark backdrops without a box behind the text.
    textShadow: '0 1px 3px color-mix(in srgb, var(--bg) 85%, transparent), 0 0 12px color-mix(in srgb, var(--bg) 55%, transparent)',
    mode: 'glass',
  }
}

export function applyGlass(root: HTMLElement, tileBlur: number | undefined, solidTiles: boolean | undefined): void {
  const v = glassVars(tileBlur, solidTiles)
  root.style.setProperty('--tile-blur', v.blur)
  root.style.setProperty('--tile-tint', v.tint)
  root.style.setProperty('--tile-text-shadow', v.textShadow)
  root.dataset.glass = v.mode
}
