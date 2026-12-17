import { test } from 'node:test'
import assert from 'node:assert/strict'
import { HONEY, SURFACES, accentTokens, contrast, inkFor, mix, parseHex, textOn, toHex } from '../src/ui/color.ts'

test('hex parsing round-trips and rejects junk', () => {
  assert.deepEqual(parseHex('#f2a20c'), [242, 162, 12])
  assert.equal(toHex([242, 162, 12]), '#f2a20c')
  assert.equal(parseHex('red'), null)
  assert.equal(parseHex('#fff'), null)
})

test('contrast matches the WCAG reference values', () => {
  assert.equal(Math.round(contrast('#000000', '#ffffff') * 100) / 100, 21)
  assert.equal(Math.round(contrast('#777777', '#ffffff') * 100) / 100, 4.48)
  assert.equal(contrast('#123456', '#123456'), 1)
})

test('mix goes from one colour to the other', () => {
  assert.equal(mix('#000000', '#ffffff', 0), '#000000')
  assert.equal(mix('#000000', '#ffffff', 1), '#ffffff')
  assert.equal(mix('#000000', '#ffffff', 0.5), '#808080')
})

test('text on a fill picks the readable candidate', () => {
  assert.equal(textOn(HONEY, '#22170a', '#ffffff'), '#22170a')
  assert.equal(textOn('#1d3b8a', '#22170a', '#ffffff'), '#ffffff')
})

test('ink is the accent when it passes, otherwise moved just far enough', () => {
  assert.equal(inkFor('#2a1f14', ['#ffffff'], '#000000'), '#2a1f14')
  const ink = inkFor(HONEY, ['#ffffff'], '#2a1f14')
  assert.ok(contrast(ink, '#ffffff') >= 4.5)
  assert.ok(contrast(mix(HONEY, '#2a1f14', 0.05), '#ffffff') < 4.5)
})

test('every accent yields readable tokens in both themes', () => {
  for (const accent of [HONEY, '#6d5cff', '#ffff00', '#00ff00', '#101010', '#ffffff', '#3a7bd5', '#e11d48', '#00a86b', '#808080']) {
    const t = accentTokens(accent)
    assert.ok(contrast(t.onAccent, t.fill) >= 4.5, `button text on ${accent}`)
    for (const bg of SURFACES.light.backgrounds) assert.ok(contrast(t.inkLight, bg) >= 4.5, `light ink of ${accent} on ${bg}`)
    for (const bg of SURFACES.dark.backgrounds) assert.ok(contrast(t.inkDark, bg) >= 4.5, `dark ink of ${accent} on ${bg}`)
    assert.ok(contrast(t.tintLight, SURFACES.light.ink) >= 4.5, `light tint of ${accent}`)
    assert.ok(contrast(t.tintDark, SURFACES.dark.ink) >= 4.5, `dark tint of ${accent}`)
    for (const bg of SURFACES.light.backgrounds) assert.ok(contrast(t.barLight, bg) >= 3, `light bars of ${accent} on ${bg}`)
    for (const bg of SURFACES.dark.backgrounds) assert.ok(contrast(t.barDark, bg) >= 3, `dark bars of ${accent} on ${bg}`)
  }
})

test('a bad accent falls back to honey; honey itself is left alone', () => {
  assert.equal(accentTokens('nope').accent, HONEY)
  const honey = accentTokens('#F2A20C')
  assert.equal(honey.accent, '#f2a20c')
  assert.equal(honey.fill, '#f2a20c')
  assert.equal(honey.onAccent, '#22170a')
  assert.equal(accentTokens('#3a7bd5').fill === '#3a7bd5', false)
})
