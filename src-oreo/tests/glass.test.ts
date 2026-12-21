import test from 'node:test'
import assert from 'node:assert/strict'
import { glassVars } from '../src/theme/glass.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'

test('solid tiles is the default and ignores the blur', () => {
  assert.equal(DEFAULT_SETTINGS.solidTiles, true)
  for (const blur of [0, 10, 30]) {
    const v = glassVars(blur, true)
    assert.equal(v.tint, 'var(--surface)')
    assert.equal(v.blur, '0px')
    assert.equal(v.mode, 'solid')
  }
})

test('glass blur 0 is fully transparent: no tint, no blur', () => {
  const v = glassVars(0, false)
  assert.equal(v.tint, 'transparent')
  assert.equal(v.blur, '0px')
  assert.equal(v.mode, 'glass')
})

test('glass tint and blur both grow to the max and stay readable', () => {
  const mid = glassVars(15, false)
  const max = glassVars(30, false)
  assert.equal(mid.blur, '15px')
  assert.match(mid.tint, /surface\) 35%/)
  assert.match(max.tint, /surface\) 70%/)
  assert.notEqual(max.textShadow, 'none')
  assert.equal(glassVars(99, false).blur, '30px', 'clamped')
  assert.equal(glassVars(Number.NaN, false).tint, 'transparent')
})
