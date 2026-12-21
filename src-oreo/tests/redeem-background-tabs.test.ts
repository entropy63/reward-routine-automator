import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'

// 6.12.0 live bug: the popup closed whenever a redeem read ran, because the
// reader's tab was active. Reads must open background tabs and never touch
// window focus; only the user-confirmed press may use an active tab.
function harness() {
  const created: { url: string; active: boolean }[] = []
  const calls: string[] = []
  const saved: Record<string, any> = {}
  const catalogCards = () => {}, skuValues = () => {}
  const context = createContext({ console, URL, Date, Promise, Array, Object, Set, Map, Number, String, Math,
    KEYS: new Proxy({}, { get: (_t, key) => key }), READ_RUN_GUARDS: { redeem: false },
    beginActivity: async () => 1, endActivity: async () => {}, currentStopEpoch: async () => 1,
    holdKeepAlive: () => {}, releaseKeepAlive: () => {}, sleep: async () => {},
    getSettings: async () => ({ keepPinnedTabs: true }), saveSettings: async () => ({}),
    withDeadline: (work: Promise<any>) => work,
    createNormalTab: async (url: string, active = true) => { created.push({ url, active }); return { id: 5 } },
    waitForTabComplete: async () => true, closeTabs: async () => 1,
    getLocal: async (k: string) => saved[k], setLocal: async (k: string, v: unknown) => { saved[k] = v },
    setLastRedeemLog: async () => {}, redeemRefusalDetail: () => '',
    buildItem: (c: any) => ({ title: 't', points: 1, toGo: null, category: c.category, available: true, href: c.href, sku: '1' }),
    mergeItems: (x: any[]) => x, goalPatch: () => ({}), goalSig: () => '', goalMatches: () => false,
    skuFromHref: (h: string) => (/(\d+)$/.exec(h) || [])[1] || '',
    readCatalogCards: catalogCards, readSkuValues: skuValues, pressRedeemNow: () => {}, pressBingGoalButton: () => {},
    chrome: {
      tabs: { update: async () => { calls.push('tabs.update') }, create: async () => { calls.push('tabs.create') } },
      windows: { update: async () => { calls.push('windows.update') }, create: async () => { calls.push('windows.create') } },
      scripting: { executeScript: async (args: any) => {
        if (args.func === catalogCards) return [{ result: { cards: [{ text: 'Roblox 1 pts', href: '/redeem/sku/1', disabled: false }], sections: [{ href: '/redeem/sa/shop', kind: 'shop' }, { href: '/redeem/sa/donate', kind: 'donate' }] } }]
        return [{ result: { title: 'X', values: [{ label: '', points: 5, available: true, href: '/redeem/sku/9' }] } }]
      } },
    } })
  const source = readFileSync(new URL('../src/background/readers/redeem-catalog.ts', import.meta.url), 'utf8')
  runInContext(stripTypeScriptTypes(source).replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"]\s*;?\s*$/gm, '').replace(/^export /gm, ''), context)
  return { created, calls, saved, run: (code: string) => runInContext(code, context) as Promise<any> }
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
