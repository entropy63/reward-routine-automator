import test from 'node:test'
import assert from 'node:assert/strict'
import { createContext, runInContext } from 'node:vm'
import { pressRedeemNow, pressBingGoalButton, readSkuValues, readCatalogCards } from '../src/background/injections/redeem-catalog-read.ts'

// A tiny fake page: elements are plain objects; selectors are matched by a
// per-test dispatcher. Enough to prove WHAT gets clicked, never a real page.
type El = { textContent: string; disabled?: boolean; attrs?: Record<string, string>; clicks: number; children: unknown[]; className: string; click(): void; getAttribute(n: string): string | null; hasAttribute(n: string): boolean }
function el(text: string, attrs: Record<string, string> = {}, disabled = false): El {
  const e: El = { textContent: text, disabled, attrs, clicks: 0, children: [], className: '',
    click() { e.clicks++; if ('aria-pressed' in attrs) { /* toggled by the page */ } },
    getAttribute: (n) => (n in attrs ? attrs[n] : null), hasAttribute: (n) => n in attrs }
  return e
}
function run(fn: Function, args: unknown[], page: { buttons: El[]; pressed?: El[]; text?: string }) {
  const document = {
    querySelectorAll: (sel: string) => sel.startsWith('button[aria-pressed]') ? (page.pressed || []) : sel === 'p' ? [] : page.buttons,
    querySelector: () => ({ innerText: page.text || '', outerHTML: '', querySelectorAll: (s: string) => (s.startsWith('button[aria-pressed]') ? page.pressed || [] : []) }),
    body: { innerText: page.text || '' },
  }
  const context = createContext({ document, console, setTimeout, Date, Promise, Array, Number, String, Math, location: { pathname: '/redeem/sku/1', search: '' } })
  return runInContext(`(${fn.toString()})(...__args)`, Object.assign(context, { __args: args })) as Promise<{ clicked?: boolean; reason?: string }>
}

test('pressRedeemNow presses only the enabled Redeem now button', async () => {
  const goal = el('Set as your Rewards goal'), redeem = el('Redeem now'), other = el('Back')
  const result = await run(pressRedeemNow, ['', 18660, 3000], { buttons: [goal, other, redeem], text: 'Amazon.sa 18,660 pts' })
  assert.equal(result.clicked, true)
  assert.equal(redeem.clicks, 1); assert.equal(goal.clicks, 0); assert.equal(other.clicks, 0)
})
test('pressRedeemNow refuses a disabled Redeem now (not enough points)', async () => {
  const redeem = el('Redeem now', { 'aria-disabled': 'true' }, true)
  const result = await run(pressRedeemNow, ['', 18660, 3000], { buttons: [redeem], text: '18,660 pts' })
  assert.equal(result.clicked, false); assert.equal(result.reason, 'not enough points'); assert.equal(redeem.clicks, 0)
})
test('pressRedeemNow refuses when the page price differs from the confirmed price', async () => {
  const redeem = el('Redeem now')
  const result = await run(pressRedeemNow, ['', 18660, 3000], { buttons: [redeem], text: 'Amazon.sa 37,325 pts' })
  assert.equal(result.clicked, false); assert.match(String(result.reason), /price/); assert.equal(redeem.clicks, 0)
})
test('pressBingGoalButton presses the goal button and never Redeem now', async () => {
  const goal = el('Set as your Rewards goal'), redeem = el('Redeem now')
  const result = await run(pressBingGoalButton, ['', 3000], { buttons: [redeem, goal] })
  assert.equal(result.clicked, true); assert.equal(goal.clicks, 1); assert.equal(redeem.clicks, 0)
})
test('pressBingGoalButton does nothing when the button is disabled', async () => {
  const goal = el('Set as your Rewards goal', {}, true)
  const result = await run(pressBingGoalButton, ['', 3000], { buttons: [goal] })
  assert.equal(result.clicked, false); assert.equal(goal.clicks, 0)
})
test('pressRedeemNow selects the wanted value button first (selection only)', async () => {
  const v50 = el('50 SAR', { 'aria-pressed': 'true' }), v100 = el('100 SAR', { 'aria-pressed': 'false' })
  const redeem = el('Redeem now')
  const page = { buttons: [v50, v100, redeem], pressed: [v50, v100], text: '37,325 pts' }
  v100.click = () => { v100.clicks++; v100.attrs!['aria-pressed'] = 'true'; v50.attrs!['aria-pressed'] = 'false' }
  const result = await run(pressRedeemNow, ['100 SAR', 37325, 4000], page)
  assert.equal(result.clicked, true); assert.equal(v100.clicks, 1); assert.equal(v50.clicks, 0); assert.equal(redeem.clicks, 1)
})
test('readSkuValues is exported for injection', () => { assert.equal(typeof readSkuValues, 'function') })

// 6.12.0 live bug: the item page hydrates AFTER the tab reports "complete".
// The reader looked for value buttons once, saw none yet, and read the page as
// a single-value item. A page whose picker mounts late must still give every
// value. The fake page mounts the picker 900ms after the script starts and has
// the price in its own <p> with "pts" in another, as the live page does.
test('readSkuValues waits for a late-mounting picker and reads every value', async () => {
  const start = Date.now()
  const prices: Record<string, string> = { '﷼50 Gift Card': '18,660', '﷼100 Gift Card': '37,325', '﷼200 Gift Card': '74,650' }
  const skus: Record<string, string> = { '﷼50 Gift Card': '000899109000', '﷼100 Gift Card': '000899109001', '﷼200 Gift Card': '000899109002' }
  const labels = Object.keys(prices)
  const buttons = labels.map((l, i) => el(l, { 'aria-pressed': i === 0 ? 'true' : 'false' }))
  const location = { pathname: '/redeem/sku/' + skus[labels[0]], search: '' }
  buttons.forEach((b, i) => { b.click = () => { b.clicks++; buttons.forEach((o) => { o.attrs!['aria-pressed'] = o === b ? 'true' : 'false' }); location.pathname = '/redeem/sku/' + skus[labels[i]] } })
  const mounted = () => Date.now() - start > 900
  const current = () => prices[labels[buttons.findIndex((b) => b.attrs!['aria-pressed'] === 'true')]]
  const main = {
    get innerText() { return `Amazon.sa Gift Card\n\n${mounted() ? 'Select an option:\n\n' : ''}${current()}\n\npts\n\nRedeem now` },
    outerHTML: '',
    querySelectorAll: (sel: string) => (sel.startsWith('button[aria-pressed]') ? (mounted() ? buttons : []) : []),
  }
  const document = { querySelector: (s: string) => (s === 'h1' ? el('Amazon.sa Gift Card') : s === 'main' ? main : null), querySelectorAll: () => [], body: main, createElement: () => el('') }
  const context = createContext({ document, console, setTimeout, Date, Promise, Array, Number, String, Math, location })
  const result = await runInContext(`(${readSkuValues.toString()})(...__args)`, Object.assign(context, { __args: [15000] })) as { values: { label: string; points: number | null; href: string }[] }
  assert.deepEqual(Array.from(result.values, (v) => v.points), [18660, 37325, 74650])
  assert.deepEqual(Array.from(result.values, (v) => v.href), labels.map((l) => '/redeem/sku/' + skus[l]))
  assert.deepEqual(Array.from(result.values, (v) => v.label), labels)
})

// Same live bug, page side: the reader's own "has a points unit" filter also
// used \b, so glued textContent dropped the "to go" cards before they were parsed.
test('readCatalogCards keeps cards whose textContent is glued (uses innerText when present)', async () => {
  const glued = [['Roblox Digital Card13,400pts3,433 to go', 'Roblox Digital Card 13,400 pts 3,433 to go', '/redeem/sku/000499109011'], ['League of Legends Gift Card6,500pts', 'League of Legends Gift Card 6,500 pts', '/redeem/sku/000499109001']]
  const mk = (glue: string, spaced: string | undefined, href: string) => ({ textContent: glue, innerText: spaced, getAttribute: (n: string) => (n === 'href' ? href : null), hasAttribute: () => false })
  for (const withInner of [true, false]) {
    const anchors = glued.map(([g, s, h]) => mk(g, withInner ? s : undefined, h))
    const document = { querySelectorAll: () => anchors, querySelector: () => null, body: { outerHTML: '' }, documentElement: { scrollHeight: 0 } }
    const context = createContext({ document, console, setTimeout, Date, Promise, Array, Number, String, Math, Set, window: { scrollTo() {} } })
    const result = await runInContext(`(${readCatalogCards.toString()})(...__args)`, Object.assign(context, { __args: [2500] })) as { cards: { text: string }[] }
    assert.equal(result.cards.length, 2, `innerText present: ${withInner}`)
  }
})
