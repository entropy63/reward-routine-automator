import test from 'node:test'
import assert from 'node:assert/strict'
import { shouldHandleCommand } from '../src/background/pure/shortcuts.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import { normalizeSettings, validateSettings } from '../src/shared/settings-validation.ts'

// Keyboard shortcuts are opt-in: the manifest always registers the keys, so
// the worker is the one that decides whether a press does anything.

test('shortcuts are off by default', () => {
  assert.equal(DEFAULT_SETTINGS.shortcutsEnabled, false)
})

test('a command does nothing while the setting is off', () => {
  assert.equal(shouldHandleCommand('run-routine', { shortcutsEnabled: false }), null)
  assert.equal(shouldHandleCommand('stop-routine', { shortcutsEnabled: false }), null)
})

test('commands map to the popup messages when the setting is on', () => {
  assert.equal(shouldHandleCommand('run-routine', { shortcutsEnabled: true }), 'RUN_FULL_ROUTINE')
  assert.equal(shouldHandleCommand('stop-routine', { shortcutsEnabled: true }), 'STOP_BATCH')
})

test('unknown commands are ignored even when on', () => {
  assert.equal(shouldHandleCommand('bogus', { shortcutsEnabled: true }), null)
  assert.equal(shouldHandleCommand('', { shortcutsEnabled: true }), null)
})

test('shortcutsEnabled setting validates as boolean and defaults off for legacy blobs', () => {
  assert.equal(normalizeSettings({ theme: 'nord' }, DEFAULT_SETTINGS).shortcutsEnabled, false)
  assert.equal(normalizeSettings({ shortcutsEnabled: true }, DEFAULT_SETTINGS).shortcutsEnabled, true)
  assert.equal(normalizeSettings({ shortcutsEnabled: 'yes' }, DEFAULT_SETTINGS).shortcutsEnabled, false)
  assert.deepEqual(validateSettings({ shortcutsEnabled: true }, DEFAULT_SETTINGS), { shortcutsEnabled: true })
  assert.throws(() => validateSettings({ shortcutsEnabled: 1 }, DEFAULT_SETTINGS, true))
})

// Alt+Shift+P (Oreo 8.0.0): toggles pause, off with the other shortcuts.
test('pause command is ignored while shortcuts are off', () => {
  assert.equal(shouldHandleCommand('pause-routine', { shortcutsEnabled: false }, { batch: {} as never }), null)
})

test('pause command pauses a running batch or routine and resumes a paused one', () => {
  const on = { shortcutsEnabled: true }
  assert.equal(shouldHandleCommand('pause-routine', on, { batch: {} as never, routine: null }), 'PAUSE_ACTIVITY')
  assert.equal(shouldHandleCommand('pause-routine', on, { batch: null, routine: {} as never }), 'PAUSE_ACTIVITY')
  assert.equal(shouldHandleCommand('pause-routine', on, { batch: {} as never, pause: { requestedAt: 1 } }), 'RESUME_ACTIVITY')
  assert.equal(shouldHandleCommand('pause-routine', on, { batch: null, routine: null }), null)
  assert.equal(shouldHandleCommand('pause-routine', on), null)
})
