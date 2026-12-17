import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { RawStats } from '../src/shared/storage.ts'
import { stats } from './fixtures.ts'
import {
  judgeSettlement, mergeStats, overlayStats, parsePoints, progressPair, searchesNeeded, statsAreCurrent, stepSkipReason,
} from '../src/core/verdicts.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('progressPair reads the trailing pair', () => {
  assert.deepEqual(progressPair('40/60'), [40, 60])
  assert.deepEqual(progressPair('Day 4 of 7 · 1/1'), [1, 1])
  assert.equal(progressPair('Day 4 of 7'), null)
  assert.equal(progressPair('3/0'), null)
  assert.equal(progressPair(null), null)
})

test('parsePoints strips grouping', () => {
  assert.equal(parsePoints('4,509'), 4509)
  assert.equal(parsePoints('1 000 pts'), 1000)
  assert.equal(parsePoints('—'), null)
})

test('stats from yesterday are not current', () => {
  assert.ok(statsAreCurrent(stats(), NOW))
  assert.ok(!statsAreCurrent(stats({ at: NOW.getTime() - 13 * 3600_000 }), NOW))
})

test('skip verdicts only skip on evidence', () => {
  const s = stats()
  assert.equal(stepSkipReason('search', s, NOW), null)
  assert.match(stepSkipReason('search', stats({ searchPoints: '60/60' }), NOW)!, /60\/60/)
  assert.match(stepSkipReason('claim', s, NOW)!, /nothing/)
  assert.equal(stepSkipReason('claim', stats({ readyToClaim: null }), NOW), null)
  assert.match(stepSkipReason('dailySet', s, NOW)!, /complete/)
  assert.equal(stepSkipReason('imageSearch', s, NOW), null)
  assert.equal(stepSkipReason('keepEarning', s, NOW), null)
  assert.match(stepSkipReason('keepEarning', stats({ keepEarning: { open: 0, total: 4 } }), NOW)!, /all 4/)
  assert.equal(stepSkipReason('keepEarning', stats({ keepEarning: { open: 0, total: 0 } }), NOW), null)
  // A stale read never skips anything.
  assert.equal(stepSkipReason('search', stats({ searchPoints: '60/60', at: 0 }), NOW), null)
})

test('searchesNeeded rounds up at 3 points a search', () => {
  assert.equal(searchesNeeded(stats(), NOW), 7)
  assert.equal(searchesNeeded(stats({ searchPoints: '60/60' }), NOW), 0)
  assert.equal(searchesNeeded(stats({ searchPoints: null }), NOW), null)
})

test('settlement: cap, not counting, round limit, continue', () => {
  assert.equal(judgeSettlement(1, [40, 60], [60, 60]).reason, 'cap')
  assert.equal(judgeSettlement(1, [40, 60], [40, 60]).reason, 'notCounting')
  assert.equal(judgeSettlement(3, [40, 60], [50, 60]).reason, 'maxRounds')
  const go = judgeSettlement(1, [40, 60], [52, 60])
  assert.equal(go.verdict, 'continue')
  assert.equal(go.more, 3)
  assert.equal(judgeSettlement(1, null, [10, 60]).verdict, 'continue')
  assert.equal(judgeSettlement(1, [0, 60], null).reason, 'unknown')
})

test('merge prefers the Earn page for activities and the dashboard for cards', () => {
  const blank: RawStats = { availablePoints: null, readyToClaim: null, dailyStreak: null, stampBonus: null, membership: null,
    searchPoints: null, activities: { bingSearch: null, dailySet: null, bingApp: null, visualSearch: null }, keepEarning: null }
  const dash = { ...blank, availablePoints: '100', stampBonus: '1,000 pts', activities: { ...blank.activities, dailySet: '1/3' } }
  const earn = { ...blank, availablePoints: '99', stampBonus: '4/12', searchPoints: '15/15', activities: { ...blank.activities, dailySet: 'Day 1 of 7 · 2/3' } }
  const m = mergeStats(dash, earn, 5)
  assert.equal(m.availablePoints, '100')
  assert.equal(m.searchPoints, '15/15')
  assert.equal(m.activities.dailySet, 'Day 1 of 7 · 2/3')
  assert.equal(m.stampBonus, '4/12')
  assert.equal(m.at, 5)
})

test('overlay keeps today\'s known values that a partial read missed', () => {
  const prev = stats()
  const partial = { ...stats({ at: NOW.getTime() }), availablePoints: null, searchPoints: '45/60' }
  const out = overlayStats(prev, partial, NOW)
  assert.equal(out.availablePoints, '4,509')
  assert.equal(out.searchPoints, '45/60')
  const stale = overlayStats(stats({ at: 0 }), partial, NOW)
  assert.equal(stale.availablePoints, null)
})
