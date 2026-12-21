import test from 'node:test'
import assert from 'node:assert/strict'
import { runGoalSync } from '../src/background/readers/goal-sync.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'
import type { Settings } from '../src/shared/settings.ts'

function rig(settings: Partial<Settings>, bingText: string | 'throw' | null, items: { title: string; points: number | null; href: string }[] = []) {
  const store: Record<string, any> = {}
  const patches: Partial<Settings>[] = []
  let reads = 0
  const deps = {
    settings: async () => ({ ...DEFAULT_SETTINGS, ...settings }),
    readGoalText: async () => { reads++; if (bingText === 'throw') throw new Error('page gone'); return bingText },
    getCatalogItems: async () => items as any,
    balance: 9967,
    load: async (k: string) => store[k], save: async (k: string, v: unknown) => { store[k] = v },
    patch: async (p: Partial<Settings>) => { patches.push(p) },
  }
  return { deps, store, patches, reads: () => reads }
}

test('sync off: no page read at all', async () => {
  const r = rig({ syncBingGoal: false }, 'Your goal X 5 to go')
  await runGoalSync(r.deps)
  assert.equal(r.reads(), 0); assert.equal(r.patches.length, 0)
})
test('sync on, no extension goal: adopts Bing goal via the catalog', async () => {
  const r = rig({ syncBingGoal: true, goalMode: 'redeem' }, 'Your goal Overwatch Digital Code—1000 Coins 33 to go',
    [{ title: 'Overwatch Digital Code—1000 Coins', points: 10000, href: '/redeem/sku/0009' }])
  await runGoalSync(r.deps)
  assert.equal(r.patches.length, 1)
  assert.equal(r.patches[0].goalRedeemPts, 10000)
  assert.equal(r.store.lastBingGoal.title, 'Overwatch Digital Code—1000 Coins')
})
test('failed read keeps the extension goal and writes nothing', async () => {
  const r = rig({ syncBingGoal: true, goalMode: 'redeem', goalRedeemTitle: 'Mine' }, 'throw')
  await runGoalSync(r.deps)
  assert.equal(r.patches.length, 0); assert.equal(r.store.goalSync, undefined)
})
test('unparseable page keeps the extension goal', async () => {
  const r = rig({ syncBingGoal: true, goalMode: 'redeem', goalRedeemTitle: 'Mine' }, 'Daily streak 101 days')
  await runGoalSync(r.deps)
  assert.equal(r.patches.length, 0)
})
test('extension goal set after the last read wins over a different Bing goal', async () => {
  const r = rig({ syncBingGoal: true, goalMode: 'redeem', goalRedeemTitle: 'New' }, 'Your goal Roblox 5 to go')
  r.store.goalSync = { extSig: 'old', bingSig: 'roblox' }
  await runGoalSync(r.deps)
  assert.equal(r.patches.length, 0)
  assert.equal(r.store.goalSync.extSig, 'new')
})
test('a number goal is never replaced', async () => {
  const r = rig({ syncBingGoal: true, goalMode: 'number', redeemGoalPts: 5000 }, 'Your goal Roblox 5 to go')
  await runGoalSync(r.deps)
  assert.equal(r.patches.length, 0)
})
