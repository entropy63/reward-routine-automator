import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dayAfter, dayHeading, duration, medalTone, relativeTime, shortDay, signed, stopwatch } from '../src/ui/format.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('stopwatch counts like a clock', () => {
  assert.equal(stopwatch(0), '0:00')
  assert.equal(stopwatch(7_400), '0:07')
  assert.equal(stopwatch(245_000), '4:05')
  assert.equal(stopwatch(3_723_000), '1:02:03')
  assert.equal(stopwatch(-5), '0:00')
})

test('durations and relative times read naturally', () => {
  assert.equal(duration(20_000), 'under a minute')
  assert.equal(duration(6 * 60_000), '6 min')
  assert.equal(duration(72 * 60_000), '1 h 12 min')
  const now = NOW.getTime()
  assert.equal(relativeTime(now - 10_000, now), 'just now')
  assert.equal(relativeTime(now - 5 * 60_000, now), '5 min ago')
  assert.equal(relativeTime(now - 3 * 3600_000, now), '3 h ago')
  assert.equal(relativeTime(now - 26 * 3600_000, now), 'yesterday')
})

test('signed numbers use a real minus sign and group digits', () => {
  assert.equal(signed(1250), '+1,250')
  assert.equal(signed(-40), '\u221240')
  assert.equal(signed(0), '0')
})

test('days are short and grouped by today and yesterday', () => {
  assert.equal(shortDay('2026-12-03'), 'Dec 3')
  assert.equal(dayHeading(new Date(2026, 11, 17, 8).getTime(), NOW), 'Today')
  assert.equal(dayHeading(new Date(2026, 11, 16, 8).getTime(), NOW), 'Yesterday')
  assert.equal(dayHeading(new Date(2026, 11, 14, 8).getTime(), NOW), 'Mon, Dec 14')
  assert.equal(dayAfter(9, NOW), 'Dec 26')
})

test('membership names map to a medal tone', () => {
  assert.equal(medalTone('Gold Member'), 'gold')
  assert.equal(medalTone('Silver'), 'silver')
  assert.equal(medalTone('Level 1'), 'member')
  assert.equal(medalTone(null), 'member')
})
