import { test } from 'node:test'
import assert from 'node:assert/strict'
import { normalizeSettings } from '../src/shared/settings.ts'
import { EMPTY_SCHEDULE } from '../src/shared/storage.ts'
import { atTimeToday, dueWork, inQuietHours, nextProwlAt, prowlSearchCount, randomDelayMs } from '../src/core/schedule.ts'

const at = (h: number, m = 0) => new Date(2026, 11, 17, h, m)

test('scheduled run is owed once the time has passed, once a day', () => {
  const s = normalizeSettings({ scheduleEnabled: true, scheduleTime: '09:00' })
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(8, 59), false).scheduledRun, false)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(9, 0), false).scheduledRun, true)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(23, 0), false).scheduledRun, true) // browser was closed at 9
  assert.equal(dueWork(s, { ...EMPTY_SCHEDULE, lastScheduleDay: '2026-12-17' }, at(10), false).scheduledRun, false)
  assert.equal(dueWork(s, { ...EMPTY_SCHEDULE, lastRunDay: '2026-12-17' }, at(10), false).scheduledRun, false)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(10), true).scheduledRun, false)
})

test('nudge and prowl', () => {
  const s = normalizeSettings({ nudgeEnabled: true, nudgeTime: '20:00', prowlEnabled: true })
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(19), false).nudge, false)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at(20, 5), false).nudge, true)
  assert.equal(dueWork(s, { ...EMPTY_SCHEDULE, nextProwlAt: at(12).getTime() }, at(12, 1), false).prowl, true)
  assert.equal(dueWork(s, { ...EMPTY_SCHEDULE, nextProwlAt: at(12).getTime() }, at(12, 1), true).prowl, false)
})

test('startup countdown fires when due', () => {
  const s = normalizeSettings({})
  assert.equal(dueWork(s, { ...EMPTY_SCHEDULE, pendingStartupAt: at(9).getTime() }, at(9, 1), false).startupConfirmed, true)
})

test('random helpers stay inside their windows', () => {
  const s = normalizeSettings({ prowlMinMin: 15, prowlMaxMin: 45 })
  assert.equal(nextProwlAt(s, 0, () => 0), 15 * 60_000)
  assert.equal(nextProwlAt(s, 0, () => 0.999999), Math.round(44.99997 * 60_000))
  assert.equal(prowlSearchCount(() => 0), 2)
  assert.equal(prowlSearchCount(() => 0.9999), 5)
  assert.equal(randomDelayMs(5, 15, () => 0.5), 10_000)
  assert.equal(atTimeToday('00:30', at(12)), new Date(2026, 11, 17, 0, 30).getTime())
})

test('quiet hours cross midnight and hold back background rounds only', () => {
  const s = normalizeSettings({ prowlEnabled: true, quietHoursEnabled: true, quietStart: '23:00', quietEnd: '07:00' })
  assert.equal(inQuietHours(s, at(22, 59)), false)
  assert.equal(inQuietHours(s, at(23, 0)), true)
  assert.equal(inQuietHours(s, at(3)), true)
  assert.equal(inQuietHours(s, at(7, 0)), false)
  const day = normalizeSettings({ quietHoursEnabled: true, quietStart: '12:00', quietEnd: '14:00' })
  assert.equal(inQuietHours(day, at(13)), true)
  assert.equal(inQuietHours(day, at(14)), false)
  assert.equal(inQuietHours(normalizeSettings({ quietHoursEnabled: false }), at(3)), false)
  assert.equal(inQuietHours(normalizeSettings({ quietStart: '05:00', quietEnd: '05:00' }), at(5)), false)
  const owed = { ...EMPTY_SCHEDULE, nextProwlAt: at(2).getTime() }
  assert.equal(dueWork(s, owed, at(3), false).prowl, false)
  assert.equal(dueWork(s, owed, at(7, 1), false).prowl, true)
  const sched = normalizeSettings({ scheduleEnabled: true, scheduleTime: '00:20' })
  assert.equal(dueWork(sched, EMPTY_SCHEDULE, at(0, 30), false).scheduledRun, true) // a chosen time is never held back
})

test('the new settings normalize', () => {
  const s = normalizeSettings({ quietStart: '25:00', quietEnd: 'x', querySources: ['facts', 'nope', 'local'] })
  assert.equal(s.quietStart, '23:00')
  assert.equal(s.quietEnd, '07:00')
  assert.deepEqual(s.querySources, ['facts', 'local'])
})
