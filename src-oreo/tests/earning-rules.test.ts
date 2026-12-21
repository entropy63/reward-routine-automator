import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parseStreakCard, parsePerk, parseDailySetPoints, parseKeepEarningPoints,
  streakIsActive, streakReward, recordStreakDay, effectiveGoal, addDays,
} from '../src/background/pure/earning-rules.ts'

// Fixtures are the live-scan texts (2026-12-21, /sa/ region) — see live-scan-notes.md.
const SEARCH = 'Bing Search Streak Day 4 of 7 streak completed. Complete the next day to earn 3 points. Search: 1/1'
const BING_APP = 'Bing App Streak +5 Day 2 of 7 streak completed. Complete the next day to earn 10 points.'
const EDGE = 'Edge Browsing Day 0 of 7 streak completed. Complete the next day to earn 5 points. 0/30 min'

test('streak card: day, sentence reward and bar max are read', () => {
  assert.deepEqual(parseStreakCard({ text: SEARCH, max: 100 }), { day: 4, of: 7, next: 3, final: 100, guessed: false })
  assert.deepEqual(parseStreakCard({ text: EDGE, max: 120 }), { day: 0, of: 7, next: 5, final: 120, guessed: false })
})

test('streak card: number and sentence disagree → trust the sentence, tag guessed', () => {
  const card = parseStreakCard({ text: BING_APP, max: 50 })
  assert.equal(card?.next, 10)
  assert.equal(card?.guessed, true)
})

test('streak card: no bar max → final falls back to next, guessed', () => {
  const card = parseStreakCard({ text: SEARCH, max: null })
  assert.equal(card?.final, 3)
  assert.equal(card?.guessed, true)
})

test('streak card: garbage or empty gives null, never a guess', () => {
  assert.equal(parseStreakCard(null), null)
  assert.equal(parseStreakCard({ text: '', max: 5 }), null)
  assert.equal(parseStreakCard({ text: 'Welcome back!', max: 5 }), null)
  assert.equal(parseStreakCard({ text: 'Day 4 of 7', max: 100 }), null) // no reward sentence → cannot forecast
})

test('perks are read by label and ignore the earned-last-month pair', () => {
  const text = 'Monthly level up bonus 420 earned 420/420 Default search bonus 210 Pending Bing Star bonus Up to 2,100'
  assert.equal(parsePerk(text, 'levelUp'), 420)
  assert.equal(parsePerk(text, 'defaultSearch'), 210)
  assert.equal(parsePerk('Bing Star bonus Up to 2,100', 'levelUp'), null)
  assert.equal(parsePerk(null, 'levelUp'), null)
})

test('daily set tile points sum, with a sanity cap', () => {
  assert.equal(parseDailySetPoints('Daily set 10 pts 10 pts 10 pts Resets in 14h'), 30)
  assert.equal(parseDailySetPoints('Daily set Resets in 14h'), null)
  assert.equal(parseDailySetPoints('Daily set 9999 pts'), null)
})

test('keep earning "10/30" → earned and total', () => {
  assert.deepEqual(parseKeepEarningPoints('Keep earning 10/30 +20 +5 +5'), { earned: 10, total: 30 })
  assert.equal(parseKeepEarningPoints('Keep earning'), null)
})

const hist = (rows: Array<[string, number]>) => rows.map(([day, d]) => ({ day, d: { search: d } }))

test('auto: counts only when the card exists AND its day moved within 2 days', () => {
  const card = { day: 4, of: 7, next: 3, final: 100, guessed: false }
  const moving = hist([['2026-12-19', 3], ['2026-12-20', 4], ['2026-12-21', 4]])
  assert.equal(streakIsActive('search', 'auto', card, moving, '2026-12-21').active, true)
  const stuck = hist([['2026-12-19', 4], ['2026-12-20', 4], ['2026-12-21', 4]])
  const r = streakIsActive('search', 'auto', card, stuck, '2026-12-21')
  assert.equal(r.active, false)
  assert.match(r.reason, /not active/)
  assert.equal(streakIsActive('search', 'auto', null, moving, '2026-12-21').active, false)
  assert.equal(streakIsActive('search', 'auto', card, [], '2026-12-21').active, false)
  // old movement does not count
  const old = hist([['2026-12-10', 1], ['2026-12-11', 2], ['2026-12-19', 2], ['2026-12-21', 2]])
  assert.equal(streakIsActive('search', 'auto', { ...card, day: 2 }, old, '2026-12-21').active, false)
})

test('a streak restart (day goes back down) counts as movement', () => {
  const card = { day: 1, of: 7, next: 3, final: 100, guessed: false }
  const h = hist([['2026-12-20', 7], ['2026-12-21', 1]])
  assert.equal(streakIsActive('search', 'auto', card, h, '2026-12-21').active, true)
})

test('on forces count when the card exists; off never counts', () => {
  const card = { day: 0, of: 7, next: 5, final: 120, guessed: false }
  assert.equal(streakIsActive('edge', 'on', card, [], '2026-12-21').active, true)
  assert.equal(streakIsActive('edge', 'on', null, [], '2026-12-21').active, false)
  assert.equal(streakIsActive('edge', 'off', card, hist([['2026-12-20', 1], ['2026-12-21', 2]]), '2026-12-21').active, false)
})

test('reward cycle: days N+1..6 at next, day 7 at final, then restart with a stamp', () => {
  const card = { day: 4, of: 7, next: 3, final: 100, guessed: false }
  assert.deepEqual(streakReward(card, 1), { pts: 3, stamp: false }) // day 5
  assert.deepEqual(streakReward(card, 2), { pts: 3, stamp: false }) // day 6
  assert.deepEqual(streakReward(card, 3), { pts: 100, stamp: true }) // day 7
  assert.deepEqual(streakReward(card, 4), { pts: 3, stamp: false }) // restart day 1
  assert.deepEqual(streakReward(card, 10), { pts: 100, stamp: true }) // second day 7
  const fresh = { day: 0, of: 7, next: 5, final: 120, guessed: false }
  assert.equal(streakReward(fresh, 7).pts, 120)
})

test('recordStreakDay keeps one row per day, sorted, capped', () => {
  let h = recordStreakDay(null, '2026-12-20', { search: { day: 3, of: 7, next: 3, final: 100, guessed: false } })
  h = recordStreakDay(h, '2026-12-21', { search: { day: 4, of: 7, next: 3, final: 100, guessed: false }, edge: null })
  h = recordStreakDay(h, '2026-12-21', { search: { day: 4, of: 7, next: 3, final: 100, guessed: false } })
  assert.equal(h.length, 2)
  assert.equal(h[1].d.search, 4)
  assert.equal(h[1].d.edge, undefined)
  let long = h
  for (let i = 0; i < 40; i++) long = recordStreakDay(long, addDays('2027-01-01', i), {})
  assert.ok(long.length <= 21)
  assert.deepEqual(recordStreakDay([{ nope: 1 } as any], '2026-12-21', {}).map(r => r.day), ['2026-12-21'])
})

test('recordStreakDay stores the day sources when given', () => {
  const h = recordStreakDay([], '2026-12-21', {}, { dailySetPts: 30, keepEarningPts: 10 })
  assert.equal(h[0].dailySetPts, 30)
  assert.equal(h[0].keepEarningPts, 10)
  const again = recordStreakDay(h, '2026-12-21', {}, { keepEarningPts: 20 })
  assert.equal(again[0].keepEarningPts, 20) // keep-earning only grows through the day
  assert.equal(again[0].dailySetPts, 30)
})

test('addDays crosses month and year', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01')
  assert.equal(addDays('2026-12-21', 0), '2026-12-21')
  assert.equal(addDays('2027-03-01', -1), '2027-02-28')
})

test('effectiveGoal: redeem mode uses the saved card, else the plain number', () => {
  const base = { goalMode: 'number', redeemGoalPts: 5000, goalRedeemPts: 0, goalRedeemTitle: '', goalRedeemLabel: '' } as any
  assert.deepEqual(effectiveGoal(base), { target: 5000, label: '' })
  const redeem = { ...base, goalMode: 'redeem', goalRedeemPts: 18660, goalRedeemTitle: 'Amazon.sa', goalRedeemLabel: 'Amazon.sa 50 SAR' }
  assert.deepEqual(effectiveGoal(redeem), { target: 18660, label: 'Amazon.sa 50 SAR' })
  assert.deepEqual(effectiveGoal({ ...redeem, goalRedeemLabel: '' }), { target: 18660, label: 'Amazon.sa' })
  // redeem mode with no saved points falls back to the number
  assert.equal(effectiveGoal({ ...redeem, goalRedeemPts: 0 }).target, 5000)
})
