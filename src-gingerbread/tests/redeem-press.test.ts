import test from 'node:test'
import assert from 'node:assert/strict'
import { createContext, runInContext } from 'node:vm'
import { pressRedeemNow, pressBingGoalButton, readSkuValues } from '../src/background/injections/redeem-catalog-read.ts'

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
