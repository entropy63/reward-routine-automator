import test from 'node:test'
import assert from 'node:assert/strict'
import { countdown, dayBars, goalGauge, nextRunPeak, runView, streakRows, stripCells } from '../src/popup/today/model.ts'
import { defaultWidgets, lonelyCompact, normalizeWidgets } from '../src/popup/lib/widget-layout.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import type { RunState, Stats } from '../src/shared/storage.ts'

const entry = (day: string, first: number, last: number) => ({ day, first, last, at: 0 })

test('dayBars scales to the best day, never negative, text equivalent states the totals', () => {
  const m = dayBars([entry('2026-12-18', 100, 150), entry('2026-12-19', 150, 150), entry('2026-12-20', 150, 120), entry('2026-12-21', 120, 220)], 14)
  assert.deepEqual(m.bars.map(b => b.pts), [50, 0, 0, 100])
  assert.deepEqual(m.bars.map(b => b.ratio), [0.5, 0, 0, 1])
  assert.equal(m.bars[3].last, true)
  assert.match(m.text, /150 in total, best day 100/)
  assert.match(dayBars([entry('2026-12-21', 1, 2)]).text, /after a couple of days/)
  assert.equal(dayBars(null).bars.length, 0)
})

test('dayBars keeps only the newest 14 days', () => {
  const h = Array.from({ length: 20 }, (_, i) => entry(`2026-12-${String(i + 1).padStart(2, '0')}`, 0, 10))
  assert.equal(dayBars(h, 14).bars.length, 14)
  assert.equal(dayBars(h, 14).bars[0].day, '2026-12-07')
})

test('goalGauge maths: clamps, remaining, reached, no data', () => {
  assert.deepEqual(goalGauge(6900, 10000), { pct: 0.69, toGo: 3100, reached: false })
  assert.deepEqual(goalGauge(12000, 10000), { pct: 1, toGo: 0, reached: true })
  assert.deepEqual(goalGauge(null, 500), { pct: 0, toGo: 500, reached: false })
  assert.equal(goalGauge(10, 0).pct, 0)
})

const stats = (over: Partial<Stats> = {}) => ({ at: new Date(2026, 11, 21, 9).getTime(), activities: { bingSearch: 'Day 4 of 7 · 1/1', dailySet: 'Day 2 of 7 · 1/3', bingApp: 'Day 1 of 7 · 0/1', visualSearch: null }, ...over }) as unknown as Stats

test('streakRows dims streaks without a card or that are switched off, and says why in words', () => {
  const rows = streakRows({ ...DEFAULT_SETTINGS, streakDailySetMode: 'off' }, stats(), [], '2026-12-21', new Date(2026, 11, 21, 12))
  const by = Object.fromEntries(rows.map(r => [r.key, r]))
  assert.equal(by.dailySet.active, false)
  assert.equal(by.dailySet.note, 'off')
  assert.equal(by.bingApp.active, false) // no card read
  assert.equal(by.bingApp.note, 'not kept up')
  assert.equal(rows.length, 4)
  assert.ok(rows.every(r => r.days.length === 7))
})

test('streakRows notes: day count when done, "n of m" or "not done" when pending', () => {
  const rows = streakRows({ ...DEFAULT_SETTINGS, streakSearchMode: 'on', streakDailySetMode: 'on', streakBingAppMode: 'on' }, stats({ streakCards: { search: { day: 4, of: 7, next: 5, final: 50, guessed: false }, dailySet: { day: 2, of: 7, next: 5, final: 50, guessed: false }, bingApp: { day: 1, of: 7, next: 5, final: 50, guessed: false } } } as Partial<Stats>), [], '2026-12-21', new Date(2026, 11, 21, 12))
  const by = Object.fromEntries(rows.map(r => [r.key, r.note]))
  assert.equal(by.bingSearch, 'day 4')
  assert.equal(by.dailySet, '1 of 3')
  assert.equal(by.bingApp, 'not done')
})

const rs = (over: Partial<RunState>): RunState => ({ v: 1, stopEpoch: 0, activity: null, batch: null, rightSizeRun: null, routine: null, captures: { capturing: [], opened: {} }, ...over })
const batch = (remaining: number, extra = {}) => ({ runId: 7, remaining, tabId: null, nextRunAt: null, ...extra })

test('run progress: total = biggest remaining seen, points this run from the start value', () => {
  let peak = nextRunPeak(null, batch(14), 90)
  peak = nextRunPeak(peak, batch(6), 130)
  assert.equal(peak.peak, 14)
  const v = runView(rs({ batch: batch(6, { nextRunAt: 5000, pendingQuery: { query: 'weather', api: 'x' } }) }), peak, 130, 'old')!
  assert.deepEqual([v.done, v.total, v.pointsThisRun, v.query, v.kind], [8, 14, 40, 'weather', 'search'])
  assert.equal(nextRunPeak(peak, { ...batch(20), runId: 8 }, 130).startDone, 130) // new run resets
  assert.equal(runView(rs({}), null, null, null), null)
})

test('run view flags pause states and routine kind', () => {
  const p = nextRunPeak(null, batch(5), null)
  assert.equal(runView(rs({ batch: batch(5), pause: { requestedAt: 1 } }), p, null, null)!.pausing, true)
  assert.equal(runView(rs({ batch: batch(5), pause: { requestedAt: 1, effectiveAt: 2 } }), p, null, null)!.paused, true)
  assert.equal(runView(rs({ routine: { pendingSteps: [] } as unknown as RunState['routine'] }), null, null, null)!.kind, 'routine')
  assert.equal(runView(rs({ batch: batch(5) }), p, null, null)!.pointsThisRun, null)
})

test('countdown and strip cells', () => {
  assert.equal(countdown(null, 0), null)
  assert.equal(countdown(12_000, 0), '12 s')
  assert.equal(countdown(65_000, 0), '1 m 05 s')
  assert.equal(countdown(1000, 5000), null)
  assert.deepEqual(stripCells(8, 14), { cells: 14, filled: 8 })
  assert.deepEqual(stripCells(15, 30), { cells: 20, filled: 10 })
  assert.deepEqual(stripCells(0, 0), { cells: 1, filled: 0 })
})

test('default board: ring + gauge pair up as half tiles; without a goal the ring is full width; saved format stays v:1', () => {
  assert.deepEqual(defaultWidgets(true).map(w => `${w.id}:${w.size}`), ['balance:wide', 'search:compact', 'goal:compact', 'streaks:wide', 'plan:wide'])
  assert.equal(defaultWidgets(false).find(w => w.id === 'search')!.size, 'wide')
  assert.ok(!defaultWidgets(true).some(w => w.id === 'history'))
  assert.deepEqual(normalizeWidgets({ v: 1, s: 1, items: [{ id: 'search', size: 'compact' }] }), [{ id: 'search', size: 'compact' }])
})

test('lonelyCompact: an unpaired half tile spans the row', () => {
  const c = (id: string, size: string) => ({ id, size }) as never
  const items = [c('balance', 'wide'), c('search', 'compact'), c('goal', 'compact'), c('history', 'compact'), c('streaks', 'wide')]
  assert.deepEqual(items.map((_, i) => lonelyCompact(items, i)), [false, false, false, true, false])
})

test('migration: a pre-Oreo layout gets the ring next to the goal once; the s flag stops it; empty boards stay empty', () => {
  const legacy = { v: 1, items: [{ id: 'balance', size: 'wide' }, { id: 'streaks', size: 'wide' }, { id: 'goal', size: 'wide' }, { id: 'plan', size: 'wide' }] }
  assert.deepEqual(normalizeWidgets(legacy).map(w => w.id), ['balance', 'streaks', 'search', 'goal', 'plan'])
  assert.deepEqual(normalizeWidgets({ v: 1, items: [{ id: 'balance', size: 'wide' }, { id: 'goal', size: 'compact' }] }).map(w => `${w.id}:${w.size}`), ['balance:wide', 'search:compact', 'goal:compact'])
  assert.deepEqual(normalizeWidgets({ v: 1, items: [{ id: 'balance', size: 'wide' }, { id: 'plan', size: 'wide' }] }).map(w => w.id), ['balance', 'search', 'plan'])
  // flagged = the user has seen it: removing the ring sticks
  assert.deepEqual(normalizeWidgets({ ...legacy, s: 1 }).map(w => w.id), ['balance', 'streaks', 'goal', 'plan'])
  assert.deepEqual(normalizeWidgets({ v: 1, items: [] }), [])
  assert.equal(normalizeWidgets({ v: 1, items: [{ id: 'search', size: 'wide' }] }).length, 1)
})
