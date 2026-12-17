import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, normalizeOrder, normalizeSettings, STEP_IDS } from '../src/shared/settings.ts'

test('missing or garbage settings fall back to defaults', () => {
  assert.deepEqual(normalizeSettings(undefined), DEFAULT_SETTINGS)
  assert.deepEqual(normalizeSettings('nope'), DEFAULT_SETTINGS)
})

test('numbers are clamped and delays kept in order', () => {
  const s = normalizeSettings({ searchCount: 999, minDelaySec: 40, maxDelaySec: 10, confirmDelaySec: 1 })
  assert.equal(s.searchCount, 60)
  assert.equal(s.minDelaySec, 40)
  assert.equal(s.maxDelaySec, 40)
  assert.equal(s.confirmDelaySec, 30)
})

test('step order keeps known ids once and appends new ones', () => {
  const order = normalizeOrder(['search', 'bogus', 'search', 'claim'], STEP_IDS)
  assert.deepEqual(order.slice(0, 2), ['search', 'claim'])
  assert.equal(order.length, STEP_IDS.length)
})

test('query sources keep only enabled known ids, and may be empty', () => {
  assert.deepEqual(normalizeSettings({ querySources: ['wikipedia', 'x', 'local'] }).querySources, ['wikipedia', 'local'])
  assert.deepEqual(normalizeSettings({ querySources: [] }).querySources, [])
})

test('bad times and colors are rejected', () => {
  const s = normalizeSettings({ scheduleTime: '25:00', accent: 'red', appearance: 'neon' })
  assert.equal(s.scheduleTime, DEFAULT_SETTINGS.scheduleTime)
  assert.equal(s.accent, DEFAULT_SETTINGS.accent)
  assert.equal(s.appearance, 'system')
})
