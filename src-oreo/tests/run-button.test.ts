import test from 'node:test'
import assert from 'node:assert/strict'
import type { RunState } from '../src/shared/storage.ts'
import {
  runModeOf, chipOf, runProgress, popoverFor, mainClickFor, popoverVisible, popoverDelay, pauseCommandFor,
  POPOVER_OPEN_MS, POPOVER_CLOSE_MS, TOUCH_AUTOCLOSE_MS,
} from '../src/popup/shell/run-ui.ts'

const idle = (): RunState => ({ v: 1, stopEpoch: 0, activity: null, batch: null, rightSizeRun: null, routine: null, captures: { capturing: [], opened: {} } })
const batch = (remaining = 5): RunState => ({ ...idle(), batch: { runId: 1, remaining, tabId: null, nextRunAt: null } })
const routine = (pending = ['a', 'b']): RunState => ({ ...idle(), routine: { startDay: 'd', pendingSteps: pending, pendingTabs: [], skipped: [], enabledSteps: ['a', 'b', 'c', 'd'] } })

test('runModeOf: idle, running, pausing, paused, resuming', () => {
  assert.equal(runModeOf(idle()), 'idle')
  assert.equal(runModeOf(batch()), 'running')
  assert.equal(runModeOf(routine()), 'running')
  assert.equal(runModeOf({ ...idle(), activity: { label: 'Claim' } }), 'running')
  assert.equal(runModeOf({ ...batch(), pause: { requestedAt: 1 } }), 'pausing')
  assert.equal(runModeOf({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }), 'paused')
  assert.equal(runModeOf({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }, true), 'resuming')
  assert.equal(runModeOf(idle(), true), 'idle')
})

test('chipOf: text and flags for each state', () => {
  assert.deepEqual(chipOf(idle()), { text: 'Idle', live: false })
  assert.deepEqual(chipOf(batch(7)), { text: 'Searching · 7 left', live: true })
  assert.deepEqual(chipOf(routine()), { text: 'Routine · 2 left', live: true })
  assert.deepEqual(chipOf({ ...idle(), activity: { label: 'Daily set' } }), { text: 'Daily set', live: true })
  assert.deepEqual(chipOf({ ...batch(), pause: { requestedAt: 1 } }), { text: 'Pausing…', live: true })
  assert.deepEqual(chipOf({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }), { text: 'Paused', live: false, paused: true })
  assert.deepEqual(chipOf(idle(), 'Boom'), { text: 'Error', live: false, error: true })
  assert.equal(chipOf(batch(), 'Boom').text, 'Error')
})

test('runProgress: batch uses the biggest remaining seen, routine uses enabled steps', () => {
  assert.equal(runProgress(idle(), 0), 0)
  assert.equal(runProgress(batch(5), 20), 0.75)
  assert.equal(runProgress(batch(20), 20), 0)
  assert.equal(runProgress(batch(0), 20), 1)
  assert.equal(runProgress(batch(5), 0), 0)
  assert.equal(runProgress(routine(['a']), 0), 0.75)
  assert.equal(runProgress({ ...idle(), activity: { label: 'x' } }, 0), 0)
})

test('popoverFor: which actions each run mode offers (batch or routine only)', () => {
  assert.equal(popoverFor(idle(), 'idle', false), null)
  assert.equal(popoverFor({ ...idle(), activity: { label: 'Claim' } }, 'running', false), null)
  assert.deepEqual(popoverFor(batch(), 'running', false), { state: 'running', label: 'Pause run', hint: '', stop: false })
  assert.deepEqual(popoverFor(batch(), 'running', true), { state: 'running', label: 'Pause run', hint: '', stop: true })
  const pausing = popoverFor({ ...batch(), pause: { requestedAt: 1 } }, 'pausing', false)!
  assert.equal(pausing.label, 'Cancel pause')
  assert.match(pausing.hint, /after the current action/)
  assert.equal(popoverFor({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }, 'paused', true)!.label, 'Stop run')
  assert.equal(popoverFor({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }, 'paused', true)!.stop, false, 'paused: no duplicate Stop button, the main button is Stop')
  const resuming = popoverFor({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }, 'resuming', false)!
  assert.equal(resuming.label, 'Checking progress…')
  assert.equal(resuming.state, 'resuming')
})

test('popoverVisible: hover or focus or touch opens; Esc dismisses until the inputs reset', () => {
  const off = { hover: false, focus: false, touch: false, dismissed: false }
  assert.equal(popoverVisible(off, true), false)
  assert.equal(popoverVisible({ ...off, hover: true }, true), true)
  assert.equal(popoverVisible({ ...off, focus: true }, true), true)
  assert.equal(popoverVisible({ ...off, touch: true }, true), true)
  assert.equal(popoverVisible({ ...off, hover: true, dismissed: true }, true), false)
  assert.equal(popoverVisible({ ...off, hover: true }, false), false)
})

test('popoverDelay: 150ms to open on hover, instant on focus/touch, 250ms to close', () => {
  const off = { hover: false, focus: false, touch: false, dismissed: false }
  assert.equal(popoverDelay(false, true, { ...off, hover: true }), POPOVER_OPEN_MS)
  assert.equal(POPOVER_OPEN_MS, 150)
  assert.equal(popoverDelay(false, true, { ...off, focus: true }), 0)
  assert.equal(popoverDelay(false, true, { ...off, touch: true }), 0)
  assert.equal(popoverDelay(true, false, off), POPOVER_CLOSE_MS)
  assert.equal(POPOVER_CLOSE_MS, 250)
  assert.equal(popoverDelay(true, false, { ...off, dismissed: true }), 0)
  assert.equal(popoverDelay(true, true, off), 0)
  assert.equal(TOUCH_AUTOCLOSE_MS, 4000)
})

test('pauseCommandFor: Alt+Shift+P toggles pause only for a batch or routine', () => {
  assert.equal(pauseCommandFor(idle()), null)
  assert.equal(pauseCommandFor({ ...idle(), activity: { label: 'x' } }), null)
  assert.equal(pauseCommandFor(batch()), 'PAUSE_ACTIVITY')
  assert.equal(pauseCommandFor(routine()), 'PAUSE_ACTIVITY')
  assert.equal(pauseCommandFor({ ...batch(), pause: { requestedAt: 1 } }), 'RESUME_ACTIVITY')
  assert.equal(pauseCommandFor({ ...batch(), pause: { requestedAt: 1, effectiveAt: 2 } }), 'RESUME_ACTIVITY')
})

test('mainClickFor: paused Play resumes, running Stop stops', () => {
  assert.equal(mainClickFor('idle'), 'run')
  assert.equal(mainClickFor('running'), 'stop')
  assert.equal(mainClickFor('pausing'), 'stop')
  assert.equal(mainClickFor('paused'), 'resume')
  assert.equal(mainClickFor('resuming'), 'none')
})
