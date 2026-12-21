import test from 'node:test'
import assert from 'node:assert/strict'
import {
  rateSample, pushRateSample, learnedPointsPerSearch,
  RATE_WINDOW, DEFAULT_POINTS_PER_SEARCH,
} from '../src/background/pure/search-rate.ts'
import { rightSizedCount, judgeSettlement } from '../src/background/pure/verdicts.ts'
import { prowlPlan } from '../src/background/pure/prowl.ts'
import type { Stats } from '../src/shared/storage.ts'

// Points per search varies by account (live scan: 15/15 and 60/60 pairs), so
// the fixed 3 is only the fallback. These pin how the rate is learned and
// where it is used. No live Bing: pairs here are made-up fixtures.

test('rateSample divides the pair delta by the searches done', () => {
  assert.equal(rateSample(7, [0, 60], [21, 60]), 3)
  assert.equal(rateSample(5, [0, 150], [25, 150]), 5)
})

test('rateSample ignores zero, negative and cap-clipped deltas', () => {
  assert.equal(rateSample(5, [10, 60], [10, 60]), null) // nothing moved
  assert.equal(rateSample(5, [10, 60], [8, 60]), null) // went backwards
  assert.equal(rateSample(10, [50, 60], [60, 60]), null) // cap clipped it: delta understates the rate
  assert.equal(rateSample(0, [0, 60], [6, 60]), null) // no searches
  assert.equal(rateSample(5, [0, 60], [6, 90]), null) // denominator changed: not comparable
  assert.equal(rateSample(5, null, [6, 60]), null)
  assert.equal(rateSample(1, [0, 600], [400, 600]), null) // implausible per-search rate
})

test('learnedPointsPerSearch falls back to 3 until enough samples', () => {
  assert.equal(DEFAULT_POINTS_PER_SEARCH, 3)
  assert.equal(learnedPointsPerSearch(undefined), 3)
  assert.equal(learnedPointsPerSearch([]), 3)
  assert.equal(learnedPointsPerSearch([5]), 3)
  assert.equal(learnedPointsPerSearch('junk'), 3)
  assert.equal(learnedPointsPerSearch([5, 5]), 5)
})

test('learnedPointsPerSearch takes the median so one odd batch does not move it', () => {
  assert.equal(learnedPointsPerSearch([5, 5, 1, 5, 5]), 5)
  assert.equal(learnedPointsPerSearch([5, 5, 5, 20, 5]), 5)
  assert.equal(learnedPointsPerSearch([3, 5]), 4)
})

test('learnedPointsPerSearch drops junk entries and clamps', () => {
  assert.equal(learnedPointsPerSearch([0, -2, NaN, 'x', null, 5, 5]), 5)
  assert.equal(learnedPointsPerSearch([0.1, 0.1]), 1)
  assert.equal(learnedPointsPerSearch([99, 99]), 30)
})

test('pushRateSample keeps only the newest window and rejects junk', () => {
  let s: number[] = []
  for (let i = 1; i <= RATE_WINDOW + 3; i++) s = pushRateSample(s, i)
  assert.equal(s.length, RATE_WINDOW)
  assert.equal(s[s.length - 1], RATE_WINDOW + 3)
  assert.deepEqual(pushRateSample([3], NaN), [3])
  assert.deepEqual(pushRateSample('junk', 4), [4])
})

const today = new Date(2026, 11, 21, 12, 0)
const stats = (searchPoints: string): Stats => ({ at: today.getTime(), searchPoints } as Stats)

test('batch size uses the learned rate, not the fixed 3', () => {
  // 40 points to go: 7 searches at 3/search, 4 at 10/search.
  assert.equal(rightSizedCount(stats('20/60'), 20, today).count, 14)
  assert.equal(rightSizedCount(stats('20/60'), 20, today, 10).count, 4)
})

test('settlement asks for more searches by the learned rate', () => {
  const r = judgeSettlement({ round: 1, pair: [0, 60] }, [20, 60], 3, 10)
  assert.equal(r.verdict, 'continue')
  assert.equal(r.more, 4)
})

test('settlement stops when searches stopped counting', () => {
  const r = judgeSettlement({ round: 1, pair: [20, 60] }, [20, 60], 3, 3)
  assert.equal(r.verdict, 'done')
  assert.equal(r.reason, 'notCounting')
})

const quiet = { randomSearchEnabled: true, quietHoursEnabled: true, quietHoursStart: '22:00', quietHoursEnd: '07:00' }
const plan = (over: object, st: Stats | null, now = today, rate = 3) =>
  prowlPlan({ ...quiet, ...over }, st, now, rate, () => 0.99)

test('prowl stops once the daily cap is reached', () => {
  assert.deepEqual(plan({}, stats('60/60')), { action: 'skip', reason: 'cap' })
  assert.deepEqual(plan({}, stats('63/60')), { action: 'skip', reason: 'cap' })
})

test('prowl runs a full draw when the cap is far and the read is unknown', () => {
  assert.deepEqual(plan({}, stats('0/60')), { action: 'run', count: 5 })
  assert.deepEqual(plan({}, null), { action: 'run', count: 5 })
})

test('prowl never searches past the points left, by the learned rate', () => {
  assert.deepEqual(plan({}, stats('54/60')), { action: 'run', count: 2 }) // 6 left / 3, floor of draw is 2
  assert.deepEqual(plan({}, stats('50/60'), today, 10), { action: 'run', count: 1 })
})

test('prowl respects quiet hours across midnight', () => {
  assert.deepEqual(plan({}, stats('0/60'), new Date(2026, 11, 21, 23, 30)), { action: 'skip', reason: 'quiet' })
  assert.deepEqual(plan({}, stats('0/60'), new Date(2026, 11, 22, 3, 0)), { action: 'skip', reason: 'quiet' })
  assert.equal(plan({}, stats('0/60'), new Date(2026, 11, 21, 7, 0)).action, 'run')
})

test('prowl: quiet hours with end = start means no quiet window; off means off', () => {
  assert.equal(plan({ quietHoursStart: '22:00', quietHoursEnd: '22:00' }, stats('0/60'), new Date(2026, 11, 21, 22, 30)).action, 'run')
  assert.deepEqual(plan({ randomSearchEnabled: false }, stats('0/60')), { action: 'skip', reason: 'off' })
})
