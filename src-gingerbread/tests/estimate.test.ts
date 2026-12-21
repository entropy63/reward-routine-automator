import test from 'node:test'
import assert from 'node:assert/strict'
import { estimateGoal } from '../src/background/pure/estimate.ts'
import type { EstimateInput } from '../src/background/pure/estimate.ts'

const MODES = { search: 'auto', dailySet: 'auto', edge: 'auto', bingApp: 'auto', visual: 'auto' } as const
const hist = (n: number, perDay = 100, start = 1000) =>
  Array.from({ length: n }, (_, i) => ({ day: `2026-12-${String(21 - n + 1 + i).padStart(2, '0')}`, first: start + i * perDay, last: start + i * perDay + perDay, at: 0 }))

function input(over: Partial<EstimateInput> = {}): EstimateInput {
  return {
    balance: 1000, target: 2000, today: '2026-12-21', history: [], searchPoints: null,
    dailySetTilePts: null, dailySetProgress: null, keepEarning: null,
    streakCards: {}, streakModes: { ...MODES }, streakHistory: [],
    stamps: null, perks: null, levelUpSetting: 420, defaultSearchSetting: 210,
    defaultSearchBing: false, runsPerDay: 1, ...over,
  }
}
const row = (e: ReturnType<typeof estimateGoal>, id: string) => e.breakdown.find((r) => r.id === id)

test('goal reached: 0 days, no breakdown needed', () => {
  const e = estimateGoal(input({ balance: 2500 }))
  assert.equal(e.status, 'reached'); assert.equal(e.days, 0); assert.equal(e.runs, 0)
})

test('no goal / no balance / no data are separate honest answers', () => {
  assert.equal(estimateGoal(input({ target: 0 })).status, 'no-goal')
  assert.equal(estimateGoal(input({ balance: null })).status, 'no-data')
  const e = estimateGoal(input())
  assert.equal(e.status, 'no-data'); assert.equal(e.days, null)
})

test('search: today uses the remaining cap, later days the full cap (read)', () => {
  // cap 150/day, 100 done → today 50, then 150: 1000 needed = 50 + 150*6 + ... → 50+150*6=950 <1000, so day 8
  const e = estimateGoal(input({ searchPoints: '100/150' }))
  assert.equal(e.status, 'ok'); assert.equal(e.days, 8)
  assert.equal(row(e, 'search')?.tag, 'read')
  assert.equal(row(e, 'search')?.pts, 50 + 150 * 7)
})

test('daily set: tile points are READ; else the 7-day learned average; done today pays 0 today', () => {
  const read = estimateGoal(input({ searchPoints: '150/150', dailySetTilePts: 30, dailySetProgress: { done: 3, total: 3 } }))
  assert.equal(row(read, 'dailySet')?.tag, 'read')
  // today's 3/3 done → 0 today
  assert.equal(row(read, 'dailySet')?.pts, 30 * (read.days! - 1))
  const learned = estimateGoal(input({ searchPoints: '0/150', streakHistory: [
    { day: '2026-12-19', d: {}, dailySetPts: 30 }, { day: '2026-12-20', d: {}, dailySetPts: 20 }] }))
  assert.equal(row(learned, 'dailySet')?.tag, 'learned')
  assert.equal(Math.round(row(learned, 'dailySet')!.perDay), 25)
})

test('keep earning is the learned average and pays 0 today when nothing is open', () => {
  const e = estimateGoal(input({ searchPoints: '0/150', keepEarning: { open: 0, total: 3 },
    streakHistory: [{ day: '2026-12-20', d: {}, keepEarningPts: 30 }] }))
  assert.equal(row(e, 'keepEarning')?.tag, 'learned')
  assert.equal(row(e, 'keepEarning')?.pts, 30 * (e.days! - 1))
})

test('active streak: next-day reward, then constant day-7 reward, stamp counted', () => {
  const card = { day: 4, of: 7, next: 3, final: 100, guessed: false }
  const e = estimateGoal(input({ target: 1000 + 3 + 3 + 100, searchPoints: '0/0', streakCards: { search: card },
    streakHistory: [{ day: '2026-12-20', d: { search: 3 } }] }))
  assert.equal(e.days, 3)
  assert.equal(row(e, 'streak.search')?.pts, 106)
  assert.equal(row(e, 'streak.search')?.tag, 'read')
})

test('inactive streak adds 0 and says not active', () => {
  const card = { day: 0, of: 7, next: 5, final: 120, guessed: false }
  const e = estimateGoal(input({ searchPoints: '0/150', streakCards: { edge: card } }))
  const r = row(e, 'streak.edge')
  assert.equal(r?.pts, 0); assert.equal(r?.tag, 'off'); assert.match(r!.note!, /not active/)
})

test('guessed streak card is tagged guessed', () => {
  const card = { day: 2, of: 7, next: 10, final: 50, guessed: true }
  const e = estimateGoal(input({ searchPoints: '0/150', streakCards: { bingApp: card }, streakModes: { ...MODES, bingApp: 'on' } }))
  assert.equal(row(e, 'streak.bingApp')?.tag, 'guessed')
})

test('stamp bonus: 1,000 lands on the day the 12th stamp is earned and is dated', () => {
  // 11 of 12 stamps, search streak at day 6 → next completion (day 7) is stamp #12 on day 2
  const card = { day: 5, of: 7, next: 3, final: 100, guessed: false }
  const e = estimateGoal(input({ target: 1000 + 3 + 100 + 1000, searchPoints: '0/0', stamps: { lit: 11, total: 12 },
    streakCards: { search: card }, streakModes: { ...MODES, search: 'on' } }))
  assert.equal(e.days, 2)
  assert.equal(row(e, 'stamp')?.pts, 1000)
  assert.equal(row(e, 'stamp')?.tag, 'read')
  assert.match(row(e, 'stamp')!.note!, /2026-12-22/)
})

test('level-up bonus pays on the 1st; read value wins over the setting', () => {
  // 10 days to Jan 1 from Dec 21 (day 12 is Jan 1). 150/day, goal needs more than that.
  const e = estimateGoal(input({ target: 1000 + 150 * 11 + 500, searchPoints: '150/150', perks: { levelUp: 500, defaultSearch: null } }))
  assert.equal(row(e, 'levelUp')?.pts, 500); assert.equal(row(e, 'levelUp')?.tag, 'read')
  const g = estimateGoal(input({ target: 1000 + 150 * 11 + 420, searchPoints: '150/150' }))
  assert.equal(row(g, 'levelUp')?.pts, 420); assert.equal(row(g, 'levelUp')?.tag, 'guessed')
})

test('default-search bonus only when the setting says Bing is the default', () => {
  const base = { target: 5000, searchPoints: '150/150' }
  assert.equal(row(estimateGoal(input(base)), 'defaultSearch'), undefined)
  const on = estimateGoal(input({ ...base, defaultSearchBing: true, perks: { levelUp: null, defaultSearch: 210 } }))
  assert.equal(row(on, 'defaultSearch')?.pts, 210 * 1) // one first-of-month in range
  assert.equal(row(on, 'defaultSearch')?.tag, 'read')
})

test('Bing Star is never counted', () => {
  const e = estimateGoal(input({ target: 9999, searchPoints: '150/150', perks: { levelUp: null, defaultSearch: null } }))
  assert.equal(e.breakdown.some((r) => /star/i.test(r.id + r.label)), false)
})

test('runs = days × runsPerDay', () => {
  const e = estimateGoal(input({ searchPoints: '150/150', runsPerDay: 2 }))
  assert.equal(e.runs, e.days! * 2)
})

test('range brackets the estimate; rough under 5 days of history', () => {
  const e = estimateGoal(input({ target: 5000, searchPoints: '150/150', dailySetTilePts: 30,
    streakHistory: [{ day: '2026-12-20', d: {}, keepEarningPts: 20 }] }))
  assert.ok(e.low! <= e.days! && e.days! <= e.high!)
  assert.equal(e.rough, true)
  const long = estimateGoal(input({ target: 5000, searchPoints: '150/150', history: hist(6) }))
  assert.equal(long.rough, false)
})

test('no model data falls back to the history trend, tagged learned', () => {
  const e = estimateGoal(input({ history: hist(6, 100) }))
  assert.equal(e.status, 'ok'); assert.equal(e.days, 9) // (1600-1000)/5 = 120/day → ceil(1000/120)
  assert.equal(row(e, 'trend')?.tag, 'learned')
})

test('negative trend: warns, and with no model data says no-data (never 0 days)', () => {
  const down = [{ day: '2026-12-19', first: 3000, last: 3000, at: 0 }, { day: '2026-12-20', first: 3000, last: 1000, at: 0 }, { day: '2026-12-21', first: 1000, last: 1000, at: 0 }]
  const e = estimateGoal(input({ history: down }))
  assert.equal(e.status, 'no-data')
  assert.ok(e.warnings.some((w) => /fell/i.test(w)))
  const withModel = estimateGoal(input({ history: down, searchPoints: '150/150' }))
  assert.equal(withModel.status, 'ok')
  assert.ok(withModel.warnings.some((w) => /fell/i.test(w)))
})

test('a never-reachable pace returns no-data instead of looping forever', () => {
  const e = estimateGoal(input({ target: 10_000_000, searchPoints: '1/1' }))
  assert.equal(e.days, null)
})

import { estimateFromState } from '../src/background/pure/estimate.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'

test('estimateFromState wires settings, stats and histories into one estimate', () => {
  const stats = {
    availablePoints: '9,967', readyToClaim: '0', dailyStreak: '101 days', stampBonus: '11/12', searchPoints: '60/150',
    activities: { bingSearch: null, dailySet: '3/3', bingApp: null, visualSearch: null },
    streakCards: { search: { day: 6, of: 7, next: 3, final: 100, guessed: false } },
    perks: { levelUp: 420, defaultSearch: 210 }, dailySetPts: 30,
  } as any
  const settings = { ...DEFAULT_SETTINGS, goalMode: 'redeem' as const, goalRedeemPts: 10000, goalRedeemLabel: 'Overwatch Coins', runsPerDay: 2 }
  const e = estimateFromState({ settings, stats, history: [], today: '2026-12-21',
    streakHistory: [{ day: '2026-12-20', d: { search: 5 } }] })
  assert.equal(e.status, 'ok')
  // 33 to go: search today 90 reaches it on day 1
  assert.equal(e.days, 1); assert.equal(e.runs, 2)
  assert.equal(estimateFromState({ settings: { ...settings, goalRedeemPts: 0, redeemGoalPts: 0 }, stats, history: [], streakHistory: [], today: '2026-12-21' }).status, 'no-goal')
})
