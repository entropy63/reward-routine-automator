import test from 'node:test'
import assert from 'node:assert/strict'
import {
  parsePtsText, skuFromHref, parseCardText, buildItem, mergeItems, affordVerdict,
  parseGoalText, goalSig, decideGoalSync, findCatalogMatch, valueLabelFromTitle, searchItems,
} from '../src/background/pure/redeem-catalog.ts'

// Fixture snippets modelled on live-scan-notes.md (region /sa/, 2026-12-21).
test('parsePtsText reads separators, Arabic digits and junk', () => {
  assert.equal(parsePtsText('18,660 pts'), 18660)
  assert.equal(parsePtsText('13,400'), 13400)
  assert.equal(parsePtsText('١٨٬٦٦٠ نقطة'), 18660)
  assert.equal(parsePtsText('free'), null)
  assert.equal(parsePtsText(null), null)
})

test('skuFromHref takes the digits and ignores query and host', () => {
  assert.equal(skuFromHref('/redeem/sku/000899109000'), '000899109000')
  assert.equal(skuFromHref('https://rewards.bing.com/redeem/sku/000899109002?x=1'), '000899109002')
  assert.equal(skuFromHref('/redeem/sa/donate?causeId=abc'), '')
})

test('parseCardText splits title, points and "N to go"', () => {
  assert.deepEqual(parseCardText('Roblox 13,400 pts'), { title: 'Roblox', points: 13400, toGo: null })
  assert.deepEqual(parseCardText('Overwatch Digital Code—1000 Coins 10,000 pts 33 to go'),
    { title: 'Overwatch Digital Code—1000 Coins', points: 10000, toGo: 33 })
  assert.deepEqual(parseCardText('Amazon.sa 50 SAR Gift Card 18,660 pts'),
    { title: 'Amazon.sa 50 SAR Gift Card', points: 18660, toGo: null })
  assert.deepEqual(parseCardText('Discord Nitro trial 0 pts'), { title: 'Discord Nitro trial', points: 0, toGo: null })
  assert.equal(parseCardText('Gift cards'), null)
})

test('buildItem needs a priced card and a real link', () => {
  const item = buildItem({ text: 'Carrefour 18,660 pts', href: 'https://rewards.bing.com/redeem/sku/000100200300', category: 'shop', disabled: false })
  assert.equal(item?.sku, '000100200300')
  assert.equal(item?.href, '/redeem/sku/000100200300')
  assert.equal(item?.available, true)
  assert.equal(buildItem({ text: 'Gift cards', href: '/redeem/sa/shop', category: 'featured', disabled: false }), null)
  const donate = buildItem({ text: 'Save the Kids 100 pts', href: '/redeem/sa/donate?causeId=12', category: 'donate', disabled: false })
  assert.equal(donate?.href, '/redeem/sa/donate?causeId=12')
  assert.equal(donate?.sku, '')
  assert.equal(buildItem({ text: 'Sold 500 pts', href: '/redeem/sku/1', category: 'shop', disabled: true })?.available, false)
})

test('mergeItems dedupes featured copies, prefers the specific category and keeps priced', () => {
  const featured = buildItem({ text: 'Roblox 13,400 pts', href: '/redeem/sku/000111', category: 'featured', disabled: false })!
  const shop = buildItem({ text: 'Roblox 13,400 pts', href: '/redeem/sku/000111', category: 'shop', disabled: false })!
  const other = buildItem({ text: 'Sea of Thieves 1,700 pts', href: '/redeem/sku/000222', category: 'shop', disabled: false })!
  const merged = mergeItems([featured, other, shop])
  assert.equal(merged.length, 2)
  assert.equal(merged.find(i => i.sku === '000111')?.category, 'shop')
})

test('affordVerdict: afford / short with needs / soldout / unknown', () => {
  assert.deepEqual(affordVerdict(20000, 18660, true), { state: 'afford', needs: 0 })
  assert.deepEqual(affordVerdict(9967, 18660, true), { state: 'short', needs: 8693 })
  assert.deepEqual(affordVerdict(99999, 18660, false), { state: 'soldout', needs: 0 })
  assert.deepEqual(affordVerdict(null, 18660, true), { state: 'unknown', needs: null })
  assert.deepEqual(affordVerdict(500, null, true), { state: 'unknown', needs: null })
})

test('valueLabelFromTitle and searchItems', () => {
  assert.equal(valueLabelFromTitle('50 SAR Gift Card'), '50 SAR')
  const items = [
    buildItem({ text: 'Amazon.sa 50 SAR Gift Card 18,660 pts', href: '/redeem/sku/000899109000', category: 'shop', disabled: false })!,
    buildItem({ text: 'Roblox 13,400 pts', href: '/redeem/sku/000111', category: 'shop', disabled: false })!,
  ]
  assert.deepEqual(searchItems(items, 'amazon').map(i => i.sku), ['000899109000'])
  assert.equal(searchItems(items, '').length, 2)
  assert.deepEqual(searchItems(items, 'shop').length, 2)
})

test('parseGoalText reads the dashboard goal card', () => {
  assert.deepEqual(parseGoalText('Your goal Overwatch Digital Code—1000 Coins 33 to go'),
    { title: 'Overwatch Digital Code—1000 Coins', toGo: 33 })
  assert.deepEqual(parseGoalText('Your goal: Amazon.sa 50 SAR Gift Card 8,693 to go'),
    { title: 'Amazon.sa 50 SAR Gift Card', toGo: 8693 })
  assert.deepEqual(parseGoalText('Your goal: Roblox'), { title: 'Roblox', toGo: null })
  assert.equal(parseGoalText('Daily streak 101 days'), null)
})

test('findCatalogMatch matches by normalised title', () => {
  const items = [buildItem({ text: 'Overwatch Digital Code—1000 Coins 10,000 pts', href: '/redeem/sku/0009', category: 'shop', disabled: false })!]
  assert.equal(findCatalogMatch(items, 'overwatch digital code 1000 coins')?.sku, '0009')
  assert.equal(findCatalogMatch(items, 'Nothing'), null)
})

const ext = (title: string, label = '') => ({ title, label })
test('sync off: never touches the goal', () => {
  assert.equal(decideGoalSync({ syncOn: false, goalMode: 'redeem', ext: ext('A'), bing: { title: 'B', toGo: 1 }, last: null }).action, 'keep')
})
test('number goals stay extension-only', () => {
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'number', ext: ext(''), bing: { title: 'B', toGo: 1 }, last: null }).action, 'keep')
})
test('failed read keeps the extension goal', () => {
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('A'), bing: null, last: null }).action, 'keep')
})
test('no extension goal yet: adopt Bing', () => {
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext(''), bing: { title: 'B', toGo: 1 }, last: null }).action, 'adopt')
})
test('matching goals just record', () => {
  const r = decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('Amazon.sa', '50 SAR'), bing: { title: 'Amazon.sa 50 SAR Gift Card', toGo: 5 }, last: null })
  assert.equal(r.action, 'keep'); assert.equal(r.matches, true)
})
test('extension changed since last read: extension wins', () => {
  const last = { extSig: goalSig('Old', ''), bingSig: goalSig('Roblox', '') }
  const r = decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('New'), bing: { title: 'Roblox', toGo: 1 }, last })
  assert.equal(r.action, 'keep'); assert.equal(r.extWins, true)
})
test('only Bing changed: Bing wins', () => {
  const last = { extSig: goalSig('Roblox', ''), bingSig: goalSig('Roblox', '') }
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('Roblox'), bing: { title: 'Carrefour', toGo: 1 }, last }).action, 'adopt')
})
test('both changed: extension wins; nothing changed and still different: keep', () => {
  const last = { extSig: goalSig('A', ''), bingSig: goalSig('B', '') }
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('C'), bing: { title: 'D', toGo: 1 }, last }).action, 'keep')
  const settled = { extSig: goalSig('C', ''), bingSig: goalSig('D', '') }
  assert.equal(decideGoalSync({ syncOn: true, goalMode: 'redeem', ext: ext('C'), bing: { title: 'D', toGo: 1 }, last: settled }).action, 'keep')
})

import { planAdoption, goalPatch } from '../src/background/pure/redeem-catalog.ts'
test('planAdoption uses the catalog item when it matches', () => {
  const items = [buildItem({ text: 'Overwatch Digital Code—1000 Coins 10,000 pts', href: 'https://rewards.bing.com/redeem/sku/0009', category: 'shop', disabled: false })!]
  assert.deepEqual(planAdoption({ title: 'Overwatch Digital Code—1000 Coins', toGo: 33 }, items, 9967), {
    goalMode: 'redeem', goalRedeemTitle: 'Overwatch Digital Code—1000 Coins', goalRedeemLabel: '', goalRedeemPts: 10000, goalRedeemHref: '/redeem/sku/0009',
  })
})
test('planAdoption without a catalog match derives the price from balance + to go', () => {
  const p = planAdoption({ title: 'Mystery Card', toGo: 33 }, [], 9967)
  assert.equal(p.goalRedeemPts, 10000)
  assert.equal(p.goalRedeemHref, '')
  assert.equal(planAdoption({ title: 'Mystery Card', toGo: null }, [], 9967).goalRedeemPts, 0)
})
test('goalPatch trims long titles to the settings limit', () => {
  const p = goalPatch({ title: 'x'.repeat(300), label: '50 SAR', pts: 100, href: '/redeem/sku/1' })
  assert.equal(p.goalRedeemTitle.length, 100)
  assert.equal(p.goalMode, 'redeem')
})

// 6.12.0 live bug: Roblox, Amazon.sa and Carrefour (the cards with a "N to go"
// line) never reached the catalog, so the multi-value items could not be
// opened. An anchor's textContent glues the pieces ("13,400pts3,433 to go"),
// and the unit match used \b, which finds no boundary between "s" and "3".
test('cards with a "to go" line parse from glued textContent and from spaced innerText', () => {
  for (const text of ['Amazon.sa Gift Card18,660pts8,693 to go', 'Amazon.sa Gift Card 18,660 pts 8,693 to go']) {
    const item = buildItem({ text, href: '/redeem/sku/000899109000', category: 'shop', disabled: false })
    assert.ok(item, text)
    assert.equal(item!.title, 'Amazon.sa Gift Card')
    assert.equal(item!.points, 18660)
    assert.equal(item!.toGo, 8693)
  }
  assert.equal(buildItem({ text: 'Your goalOverwatch Digital Code—1000 Coins33 to goManage rewards', href: '/redeem/sku/000499109005?', category: 'shop', disabled: false }), null)
})

test('goal text still parses when the next element is glued after "to go"', () => {
  const g = parseGoalText('Your goalOverwatch Digital Code—1000 Coins33 to goManage rewards')
  assert.deepEqual(g, { title: 'Overwatch Digital Code—1000 Coins', toGo: 33 })
})
