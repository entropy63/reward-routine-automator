import test from 'node:test'
import assert from 'node:assert/strict'
import { CATALOG_KEEP_MS, DETAIL_TTL_MS, DETAIL_VERSION, buildItem, detailFresh, keepMissed, parseCardText } from '../src/background/pure/redeem-catalog.ts'
import { parseDailySetPoints, parsePerk } from '../src/background/pure/earning-rules.ts'
import { trendPerDay } from '../src/background/pure/history.ts'
import { estimateGoal } from '../src/background/pure/estimate.ts'

// 8.1.1 bug hunt, reading and estimate side.
const item = (sku: string, seenAt?: number) => ({ title: sku, points: 1, toGo: null, category: 'shop' as const, available: true, href: `/redeem/sku/${sku}`, sku, ...(seenAt ? { seenAt } : {}) })

test('a card with a badge after or before the price is kept', () => {
  for (const text of ['Roblox 13,400 pts Out of stock', 'Roblox 13,400 pts Sold out', 'Out of stock Roblox 13,400 pts', 'Roblox 13,400 pts 3,433 to go Sale']) {
    const parsed = parseCardText(text)
    assert.equal(parsed?.title, 'Roblox', text)
    assert.equal(parsed?.points, 13400, text)
  }
  assert.equal(buildItem({ text: 'Roblox 13,400 pts Out of stock', href: '/redeem/sku/1', category: 'shop', disabled: true })?.available, false)
  assert.equal(parseCardText('Roblox 13,400 pts 3,433 to go Sale')?.toGo, 3433)
  assert.equal(parseCardText('Roblox 15,000 pts 13,400 pts')?.points, 13400, 'a clean card still uses the last price')
})

test('an incomplete catalog read keeps earlier cards, but not forever', () => {
  const now = 100 * CATALOG_KEEP_MS
  const prev = { at: now - 1000, items: [item('1'), item('2'), item('3', now - CATALOG_KEEP_MS - 1)], details: {} }
  assert.deepEqual(keepMissed([item('1')], prev, true, now).map((i) => i.sku), ['1', '2'])
  assert.deepEqual(keepMissed([item('1')], prev, false, now).map((i) => i.sku), ['1'])
})

test('old, expired and partial item details are read again', () => {
  const now = 1_000_000_000
  const d = { at: now, title: '', values: [], v: DETAIL_VERSION }
  assert.equal(detailFresh(d, now), true)
  assert.equal(detailFresh({ ...d, v: undefined }, now), false)
  assert.equal(detailFresh({ ...d, partial: true }, now), false)
  assert.equal(detailFresh({ ...d, at: now - DETAIL_TTL_MS }, now), false)
  assert.equal(detailFresh(undefined, now), false)
})

test('glued daily-set text and an "earned" pair parse correctly', () => {
  assert.equal(parseDailySetPoints('Quiz A10 ptsQuiz B10 ptsQuiz C10 pts'), 30)
  assert.equal(parsePerk('Monthly level up bonus Earned 420/420', 'levelUp'), null)
  assert.equal(parsePerk('Monthly level up bonus 420', 'levelUp'), 420)
})

test('the trend counts calendar days, not saved entries', () => {
  assert.equal(trendPerDay([{ day: '2026-12-01', first: 1000, last: 1000, at: 1 }, { day: '2026-12-11', first: 1900, last: 2000, at: 1 }]), 100)
})

test('a streak done today pays its next reward tomorrow, not again today', () => {
  const base = {
    balance: 9000, target: 9900, today: '2026-12-10', history: [], searchPoints: null, dailySetTilePts: null, dailySetProgress: { done: 3, total: 3 }, keepEarning: null,
    streakCards: { dailySet: { day: 6, of: 7, next: 30, final: 100, guessed: false } },
    streakModes: { search: 'off', dailySet: 'on', edge: 'off', bingApp: 'off', visual: 'off' } as const,
    streakHistory: [], stamps: { lit: 11, total: 12 }, perks: null, levelUpSetting: 0, defaultSearchSetting: 0, defaultSearchBing: false, runsPerDay: 1,
  }
  assert.equal(estimateGoal(base).days, 1)
  assert.equal(estimateGoal({ ...base, streakDoneToday: { dailySet: true } }).days, 2)
})
