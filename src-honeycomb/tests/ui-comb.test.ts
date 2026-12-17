import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings.ts'
import { combCell, combCells, combSummary, hexPoints, parseStreak, roundedPath, streakPips, streaks } from '../src/ui/comb.ts'
import { stats } from './fixtures.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('a hexagon has six corners inside its box, pointy at top and bottom', () => {
  const pts = hexPoints(60, 69.3, 2)
  assert.equal(pts.length, 6)
  for (const [x, y] of pts) {
    assert.ok(x >= 2 && x <= 58)
    assert.ok(y >= 2 && y <= 67.3)
  }
  assert.deepEqual(pts[0], [30, 2])
  assert.equal(pts[3][0], 30)
})

test('the rounded path is closed and softens every corner', () => {
  const d = roundedPath(hexPoints(60, 69.3), 4)
  assert.match(d, /^M/)
  assert.match(d, /Z$/)
  assert.equal((d.match(/Q/g) ?? []).length, 6)
  assert.doesNotMatch(d, /NaN/)
})

test('cells follow the routine order and skip the stats read', () => {
  const settings = normalizeSettings({ stepOrder: ['search', 'stats', 'claim', 'dailySet', 'keepEarning', 'imageSearch'] })
  assert.deepEqual(combCells(settings, stats(), NOW).map((c) => c.step), ['search', 'claim', 'dailySet', 'keepEarning', 'imageSearch'])
})

test('cells read progress pairs, keep-earning counts and pending claims', () => {
  const s = stats()
  const search = combCell('search', s, NOW)
  assert.equal(search.value, '40/60')
  assert.equal(search.state, 'partial')
  assert.ok(Math.abs(search.fraction - 2 / 3) < 1e-9)
  const daily = combCell('dailySet', s, NOW)
  assert.equal(daily.value, '3/3')
  assert.equal(daily.state, 'done')
  const image = combCell('imageSearch', s, NOW)
  assert.equal(image.state, 'empty')
  const ke = combCell('keepEarning', s, NOW)
  assert.equal(ke.value, '3/5')
  assert.equal(ke.state, 'partial')
  assert.equal(combCell('claim', s, NOW).state, 'done')
  const pending = combCell('claim', stats({ readyToClaim: '1,215' }), NOW)
  assert.equal(pending.value, '+1,215')
  assert.equal(pending.state, 'empty')
})

test('an old or missing read leaves every cell unknown', () => {
  const old = stats({ at: new Date(2026, 11, 16, 23, 0).getTime() })
  const cells = combCells(DEFAULT_SETTINGS, old, NOW)
  assert.ok(cells.every((c) => c.state === 'unknown'))
  assert.equal(combSummary(cells).known, false)
  assert.equal(combCell('keepEarning', stats({ keepEarning: null }), NOW).state, 'unknown')
  assert.equal(combCell('search', stats({ searchPoints: null }), NOW).state, 'unknown')
})

test('the summary counts capped cells', () => {
  assert.deepEqual(combSummary(combCells(DEFAULT_SETTINGS, stats(), NOW)), { done: 2, total: 5, known: true })
})

test('streak values are read as completed days plus today', () => {
  assert.deepEqual(parseStreak('Day 4 of 7 · 1/1'), { day: 4, of: 7, todayDone: true })
  assert.deepEqual(parseStreak('Day 2 of 7 · 0/3'), { day: 2, of: 7, todayDone: false })
  assert.deepEqual(parseStreak('Day 3 of 7'), { day: 3, of: 7, todayDone: null })
  assert.equal(parseStreak('0/1'), null)
  assert.equal(parseStreak('Day 9 of 7'), null)
})

test('pips mark completed days and today', () => {
  assert.deepEqual(streakPips({ day: 3, of: 7, todayDone: true }), ['done', 'done', 'today-done', 'todo', 'todo', 'todo', 'todo'])
  assert.deepEqual(streakPips({ day: 3, of: 7, todayDone: false }), ['done', 'done', 'done', 'today', 'todo', 'todo', 'todo'])
  assert.deepEqual(streakPips({ day: 2, of: 4, todayDone: null }), ['done', 'done', 'todo', 'todo'])
})

test('streaks come from today’s read only', () => {
  assert.deepEqual(streaks(stats(), NOW).map((s) => s.key), ['dailySet', 'bingSearch'])
  assert.deepEqual(streaks(stats({ at: 0 }), NOW), [])
})
