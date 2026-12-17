import { test } from 'node:test'
import assert from 'node:assert/strict'
import { chartDays, niceMax } from '../src/ui/chart.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('chart days are the last N calendar days, ending today', () => {
  const days = chartDays([], 30, NOW)
  assert.equal(days.length, 30)
  assert.equal(days[0].day, '2026-11-18')
  assert.equal(days[29].day, '2026-12-17')
  assert.ok(days.every((d) => d.gain === null && d.since === null))
})

test('each recorded day carries its gain; a gap says since when', () => {
  const history = [
    { day: '2026-12-12', points: 1000 },
    { day: '2026-12-13', points: 1150 },
    { day: '2026-12-16', points: 1500 }, // the 14th and 15th were not recorded
    { day: '2026-12-17', points: 200 }, // a redemption
  ]
  const days = chartDays(history, 6, NOW)
  assert.deepEqual(days.map((d) => d.day), ['2026-12-12', '2026-12-13', '2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17'])
  assert.equal(days[0].gain, null) // the first record has nothing to compare with
  assert.deepEqual(days[1], { day: '2026-12-13', gain: 150, since: null })
  assert.equal(days[2].gain, null)
  assert.deepEqual(days[4], { day: '2026-12-16', gain: 350, since: '2026-12-13' })
  assert.deepEqual(days[5], { day: '2026-12-17', gain: -1300, since: null })
})

test('the axis maximum is a round number at or above the data', () => {
  assert.equal(niceMax(0), 10)
  assert.equal(niceMax(7), 10)
  assert.equal(niceMax(140), 200)
  assert.equal(niceMax(230), 250)
  assert.equal(niceMax(358), 500)
  assert.equal(niceMax(500), 500)
  assert.equal(niceMax(1200), 2000)
})
