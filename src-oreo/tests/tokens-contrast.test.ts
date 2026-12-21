import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import { validateSettings } from '../src/shared/settings-validation.ts'

// Oreo 8.0 a11y gate: the design tokens must keep text readable. Reads the real
// tokens.css, so a palette tweak that breaks contrast fails here, not in review.
const css = readFileSync(new URL('../src/theme/tokens.css', import.meta.url), 'utf8')

function block(selector: string): string {
  const start = css.indexOf(selector + ' {')
  assert.ok(start >= 0, `tokens.css has ${selector}`)
  return css.slice(start, css.indexOf('}', start))
}
function token(scope: string, name: string): string {
  const m = block(scope).match(new RegExp(`${name}:\\s*(#[0-9a-fA-F]{6})`))
  assert.ok(m, `${scope} declares ${name} as a hex colour`)
  return m[1]
}
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

test('dark ramp: faint and dim text reach 4.5:1 on every surface step', () => {
  for (const name of ['--bg', '--surface', '--surface-2', '--elevated']) {
    for (const text of ['--text-faint', '--text-dim', '--text']) {
      const c = contrast(token(':root', text), token(':root', name))
      assert.ok(c >= 4.5, `${text} on ${name} is ${c.toFixed(2)}:1`)
    }
  }
})

test('light ramp: faint and dim text reach 4.5:1 on every surface step', () => {
  const scope = "html[data-appearance='light']"
  for (const name of ['--bg', '--bg-2', '--surface', '--surface-2', '--elevated']) {
    for (const text of ['--text-faint', '--text-dim', '--text']) {
      const c = contrast(token(scope, text), token(scope, name))
      assert.ok(c >= 4.5, `light ${text} on ${name} is ${c.toFixed(2)}:1`)
    }
  }
})

test('Oreo default: ink on the violet fill is AA, the Run-button glyph is >= 3:1', () => {
  assert.ok(contrast(token(':root', '--accent-ink'), token(':root', '--accent')) >= 4.5)
  assert.ok(contrast(token("html[data-theme='oreo']", '--accent-ink'), token("html[data-theme='oreo']", '--accent')) >= 4.5)
  // --grad-btn ends halfway between accent and cyan: white on that mix stays >= 3:1.
  const mix = (a: string, b: string) => '#' + [1, 3, 5].map((i) => Math.round((parseInt(a.slice(i, i + 2), 16) + parseInt(b.slice(i, i + 2), 16)) / 2).toString(16).padStart(2, '0')).join('')
  assert.ok(contrast('#ffffff', mix(token(':root', '--accent'), token(':root', '--accent-2'))) >= 3)
})

test('every theme keeps ink on its accent fill at 4.5:1', () => {
  for (const theme of ['oreo', 'catppuccin', 'geist', 'primer', 'nord', 'dracula', 'tokyo', 'gruvbox', 'rose']) {
    const scope = `html[data-theme='${theme}']`
    const c = contrast(token(scope, '--accent-ink'), token(scope, '--accent'))
    assert.ok(c >= 4.5, `${theme}: ink on accent is ${c.toFixed(2)}:1`)
  }
})

test('Oreo is the default theme with no accent override, and all 9 themes validate', () => {
  assert.equal(DEFAULT_SETTINGS.theme, 'oreo')
  assert.equal(DEFAULT_SETTINGS.accentColor, '')
  for (const theme of ['oreo', 'catppuccin', 'geist', 'primer', 'nord', 'dracula', 'tokyo', 'gruvbox', 'rose']) {
    assert.deepEqual(validateSettings({ theme }, DEFAULT_SETTINGS), { theme })
  }
  assert.throws(() => validateSettings({ theme: 'honey' }, DEFAULT_SETTINGS))
})
