import test from 'node:test'
import assert from 'node:assert/strict'
import { decideRoutineResume, decideWindowClose, RESUME_MAX_AGE_MS, RESUME_MAX_COUNT, ROUTINE_TAB_HOLD } from '../src/background/pure/run-resume.ts'
import type { RoutineState } from '../src/shared/storage.ts'

const NOW = 10_000_000
function routine(extra: Partial<RoutineState> = {}): RoutineState {
  return { startDay: '2026-12-21', pendingSteps: [], pendingTabs: [], skipped: [], startedAt: NOW - 60_000,
    ownerUntilAt: NOW - 1, stepQueue: ['dailySet', 'search'], ...extra }
}

test('no routine means nothing to decide', () => {
  assert.deepEqual(decideRoutineResume(null, NOW), { action: 'none' })
})

test('a live lease means the owner is still working, so wait', () => {
  assert.deepEqual(decideRoutineResume(routine({ ownerUntilAt: NOW + 5_000 }), NOW), { action: 'wait' })
})

test('final verification already owns the routine, so wait', () => {
  assert.deepEqual(decideRoutineResume(routine({ recovering: true }), NOW), { action: 'wait' })
})

test('young expired routine resumes from the current step and keeps order', () => {
  assert.deepEqual(decideRoutineResume(routine(), NOW), { action: 'resume', steps: ['dailySet', 'search'] })
})

test('resume age limit: 30 minutes is still ok, past it is interrupted with a reason', () => {
  assert.equal(decideRoutineResume(routine({ startedAt: NOW - RESUME_MAX_AGE_MS }), NOW).action, 'resume')
  const old = decideRoutineResume(routine({ startedAt: NOW - RESUME_MAX_AGE_MS - 1 }), NOW)
  assert.equal(old.action, 'interrupt')
  assert.match((old as { reason: string }).reason, /30 minutes/)
})

test('resume count limit: fifth resume allowed, sixth refused', () => {
  assert.equal(decideRoutineResume(routine({ resumeCount: RESUME_MAX_COUNT - 1 }), NOW).action, 'resume')
  const d = decideRoutineResume(routine({ resumeCount: RESUME_MAX_COUNT }), NOW)
  assert.equal(d.action, 'interrupt')
  assert.match((d as { reason: string }).reason, /5 times/)
})

test('missing start time or empty queue is interrupted, never guessed', () => {
  assert.equal(decideRoutineResume(routine({ startedAt: undefined }), NOW).action, 'interrupt')
  assert.equal(decideRoutineResume(routine({ stepQueue: [] }), NOW).action, 'interrupt')
  assert.equal(decideRoutineResume(routine({ stepQueue: undefined }), NOW).action, 'interrupt')
})

test('window close: stops only for the run window and never for a close the run made', () => {
  assert.equal(decideWindowClose(7, 7, new Set()), 'stop')
  assert.equal(decideWindowClose(8, 7, new Set()), 'ignore')
  assert.equal(decideWindowClose(7, null, new Set()), 'ignore')
  assert.equal(decideWindowClose(7, 7, new Set([7])), 'ignore')
})

test('tab hold mutes and blocks Memory Saver discard', () => {
  assert.deepEqual(ROUTINE_TAB_HOLD, { muted: true, autoDiscardable: false })
})
