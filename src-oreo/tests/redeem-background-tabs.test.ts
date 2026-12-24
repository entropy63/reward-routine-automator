import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'
import { DETAIL_VERSION, detailFresh, keepMissed, pricedCount } from '../src/background/pure/redeem-catalog.ts'

// 6.12.0 live bug: the popup closed whenever a redeem read ran, because the
// reader's tab was active. Reads must open background tabs and never touch
// window focus; only the user-confirmed press may use an active tab.
function harness(skuResults: any[] = []) {
  const reloads: number[] = []
  const created: { url: string; active: boolean }[] = []
  const calls: string[] = []
  const saved: Record<string, any> = {}
  const catalogCards = () => {}, skuValues = () => {}
  const context = createContext({ console, URL, Date, Promise, Array, Object, Set, Map, Number, String, Math,
    KEYS: new Proxy({}, { get: (_t, key) => key }), READ_RUN_GUARDS: { redeem: false },
    beginActivity: async () => 1, endActivity: async () => {}, currentStopEpoch: async () => 1, readRunState: async () => ({ batch: null, routine: null, activity: null }),
    holdKeepAlive: () => {}, releaseKeepAlive: () => {}, sleep: async () => {},
    getSettings: async () => ({ keepPinnedTabs: true }), saveSettings: async () => ({}),
    withDeadline: (work: Promise<any>) => work,
    createNormalTab: async (url: string) => { created.push({ url, active: false }); return { id: 5 } },
    waitForTabComplete: async () => true, closeTabs: async () => 1,
    getLocal: async (k: string) => saved[k], setLocal: async (k: string, v: unknown) => { saved[k] = v },
    setLastRedeemLog: async () => {}, redeemRefusalDetail: () => '',
    buildItem: (c: any) => ({ title: 't', points: 1, toGo: null, category: c.category, available: true, href: c.href, sku: '1' }),
    mergeItems: (x: any[]) => x, goalPatch: () => ({}), goalSig: () => '', goalMatches: () => false,
    detailFresh, keepMissed, pricedCount, DETAIL_VERSION,
    skuFromHref: (h: string) => (/(\d+)$/.exec(h) || [])[1] || '',
    readCatalogCards: catalogCards, readSkuValues: skuValues, pressRedeemNow: () => {}, pressBingGoalButton: () => {},
    chrome: {
      tabs: { reload: async (id: number) => { reloads.push(id) }, update: async () => { calls.push('tabs.update') }, create: async () => { calls.push('tabs.create') } },
      windows: { update: async () => { calls.push('windows.update') }, create: async () => { calls.push('windows.create') } },
      scripting: { executeScript: async (args: any) => {
        if (args.func === catalogCards) return [{ result: { cards: [{ text: 'Roblox 1 pts', href: '/redeem/sku/1', disabled: false }], sections: [{ href: '/redeem/sa/shop', kind: 'shop' }, { href: '/redeem/sa/donate', kind: 'donate' }] } }]
        if (skuResults.length) return [{ result: skuResults.shift() }]
        return [{ result: { title: 'X', values: [{ label: '', points: 5, available: true, href: '/redeem/sku/9' }] } }]
      } },
    } })
  const source = readFileSync(new URL('../src/background/readers/redeem-catalog.ts', import.meta.url), 'utf8')
  runInContext(stripTypeScriptTypes(source).replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"]\s*;?\s*$/gm, '').replace(/^export /gm, ''), context)
  return { created, calls, saved, reloads, run: (code: string) => runInContext(code, context) as Promise<any> }
}

test('catalog read uses background tabs only, visits only the gift-card page and keeps only its cards', async () => {
  const h = harness()
  await h.run('refreshRedeemCatalog()')
  assert.ok(h.created.length >= 1)
  assert.ok(h.created.every((t) => t.active === false), JSON.stringify(h.created))
  assert.ok(!h.calls.includes('windows.update') && !h.calls.includes('windows.create') && !h.calls.includes('tabs.create'))
  assert.equal(h.saved.redeemCatalog.items.every((i: any) => i.category === 'shop'), true)
})

test('item read uses a background tab and never focuses a window', async () => {
  const h = harness()
  await h.run("readRedeemItem('/redeem/sku/9', true)")
  assert.deepEqual(h.created.map((t) => t.active), [false])
  assert.deepEqual(h.calls.filter((c) => c.startsWith('windows.')), [])
})

test('a hidden tab that shows one value is reloaded once and the fuller read wins', async () => {
  const one = { title: 'Amazon', hidden: true, values: [{ label: '', points: 18660, available: true, href: '/redeem/sku/1' }] }
  const three = { title: 'Amazon', hidden: false, values: [50, 100, 200].map((n, i) => ({ label: `${n} Gift Card`, points: n * 373, available: true, href: `/redeem/sku/${i}` })) }
  const h = harness([one, three])
  await h.run("readRedeemItem('/redeem/sku/9', true)")
  assert.equal(h.reloads.length, 1)
  assert.equal(h.saved.redeemCatalog.details['9'].values.length, 3)
  assert.deepEqual(h.created.map((t) => t.active), [false], 'the retry reuses the same background tab')
})

test('a complete read is not reloaded', async () => {
  const three = { title: 'Amazon', hidden: true, values: [1, 2, 3].map((n) => ({ label: `${n}`, points: n, available: true, href: `/redeem/sku/${n}` })) }
  const h = harness([three])
  await h.run("readRedeemItem('/redeem/sku/9', true)")
  assert.equal(h.reloads.length, 0)
})

const val = (n: number, points: number | null = n * 10) => ({ label: `${n} SAR`, points, available: true, href: `/redeem/sku/${n}` })

test('a cut-short item read keeps the fuller stored list', async () => {
  const cut = () => ({ title: 'Amazon', hidden: true, expected: 8, values: [val(1), val(2)] })
  const h = harness([cut(), cut()])
  h.saved.redeemCatalog = { at: 1, items: [], details: { '9': { at: 1, title: 'Amazon', values: [1, 2, 3, 4, 5, 6, 7, 8].map((n) => val(n)) } } }
  const r = await h.run("readRedeemItem('/redeem/sku/9', true)")
  assert.equal(h.reloads.length, 1)
  assert.equal(h.saved.redeemCatalog.details['9'].values.length, 8)
  assert.equal(r.ok, true)
  assert.match(r.error, /last read/)
})

test('a cut-short first read is saved but marked partial, so it is read again', async () => {
  const cut = () => ({ title: 'Amazon', hidden: true, expected: 8, values: [val(1), val(2)] })
  const h = harness([cut(), cut()])
  const r = await h.run("readRedeemItem('/redeem/sku/9', false)")
  const saved = h.saved.redeemCatalog.details['9']
  assert.equal(saved.partial, true)
  assert.equal(detailFresh(saved, Date.now()), false)
  assert.match(r.error, /did not load/)
})

test('a retry without prices never replaces a good first read', async () => {
  const good = { title: 'X', hidden: true, expected: 0, values: [val(5)] }
  const bad = { title: 'X', hidden: true, expected: 0, values: [val(5, null)] }
  const h = harness([good, bad])
  const r = await h.run("readRedeemItem('/redeem/sku/9', false)")
  assert.equal(r.ok, true)
  assert.equal(h.saved.redeemCatalog.details['9'].values[0].points, 50)
})

test('an item read waits for a running redeem read instead of failing', async () => {
  const h = harness()
  await h.run("READ_RUN_GUARDS.redeem = true; sleep = async () => { READ_RUN_GUARDS.redeem = false }")
  const r = await h.run("readRedeemItem('/redeem/sku/9', false)")
  assert.equal(r.ok, true)
})

test('two asks for one item share a read', async () => {
  const h = harness()
  await h.run("Promise.all([readRedeemItem('/redeem/sku/9', false), readRedeemItem('/redeem/sku/9', false)])")
  assert.equal(h.created.length, 1)
})
