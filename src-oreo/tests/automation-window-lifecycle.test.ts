import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'
import { fakeChrome } from './fake-chrome.ts'

// normal-tabs.ts and tabs.ts in ONE context, so closeTabs() really drives the
// automation window (hold while a run is live, close when it is over).
function harness(live: boolean) {
  const fake = fakeChrome()
  const state: any = { stopEpoch: 1, routine: live ? { windowId: null, pendingTabs: [] } : null, batch: null, captures: { capturing: [], opened: {} } }
  fake.api.tabs.remove = async (ids: number | number[]) => {
    for (const id of [].concat(ids as any)) {
      const t = fake.tabs.get(id)
      fake.tabs.delete(id)
      // Chrome closes a window whose last tab goes
      if (t && ![...fake.tabs.values()].some((x) => x.windowId === t.windowId)) fake.wins.delete(t.windowId)
    }
  }
  fake.api.tabs.get = async (id: number) => { const t = fake.tabs.get(id); if (!t) throw new Error('no tab'); return t }
  const context = createContext({
    Error, Promise, Set, JSON, console, setTimeout, chrome: fake.api,
    currentStopEpoch: async () => 1, readRunState: async () => state, updateRunState: async (fn: any) => { fn(state) },
    getSettings: async () => ({ keepPinnedTabs: true }), holdKeepAlive() {}, releaseKeepAlive() {}, sleep: async () => {},
    setLastTabAction: async () => {}, STEP_LABEL: {}, isDashboardUrl: () => false, pickFinishSweep: () => [],
    decideWindowClose: () => 'ignore', ROUTINE_TAB_HOLD: {}, ROUTINE_TAB_RELEASE: {},
  })
  const strip = (file: string) => stripTypeScriptTypes(readFileSync(new URL(`../src/background/core/${file}`, import.meta.url), 'utf8'))
    .replace(/^import\s[\s\S]*?from\s+['"][^'"]+['"]\s*;?\s*$/gm, '').replace(/^export /gm, '')
  runInContext(strip('normal-tabs.ts'), context)
  runInContext(strip('tabs.ts'), context)
  return { ...fake, state, run: (code: string) => runInContext(code, context) as Promise<any> }
}

test('after the work the window closes with its last tab', async () => {
  const h = harness(false)
  const t = await h.run("createNormalTab('https://rewards.bing.com/')")
  assert.equal(await h.run(`closeTabs([${t.id}], true)`), 1)
  assert.equal([...h.wins.values()].filter((w) => w.id !== 1).length, 0)
  assert.equal(h.log.tabCreates.filter((c: any) => c.active === false && c.url == null).length, 0, 'no blank placeholder')
  // and the next job makes a fresh window, not a failure
  await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(h.log.windowCreates.length, 2)
})

test('while a run is live a blank tab keeps the window for the next step, and the end closes it', async () => {
  const h = harness(true)
  const t = await h.run("createNormalTab('https://rewards.bing.com/')")
  await h.run(`closeTabs([${t.id}], true)`)
  assert.equal(h.wins.has(t.windowId), true, 'window kept between steps')
  const next = await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(next.windowId, t.windowId)
  assert.equal(h.log.windowCreates.length, 1)
  h.state.routine = null // routine consumed
  await h.run(`closeTabs([${next.id}], true)`)
  assert.equal(h.wins.has(t.windowId), false, 'window closed once nothing is live and only Oreo tabs are left')
})

test('the automation window is never the routine window', async () => {
  const h = harness(true)
  const t = await h.run("createNormalTab('https://rewards.bing.com/')")
  await h.run(`noteRoutineWindow(${t.windowId})`)
  assert.equal(h.state.routine.windowId, null)
  await h.run('noteRoutineWindow(1)')
  assert.equal(h.state.routine.windowId, 1)
})

test('clearAllTabs targets the user window, never the automation window', async () => {
  const h = harness(false)
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  h.api.windows.getLastFocused = async () => h.wins.get(a.windowId)
  await h.run('clearAllTabs()')
  assert.ok([...h.tabs.values()].some((t) => t.id === a.id), 'automation tab untouched')
  assert.equal(h.log.tabCreates.at(-1).windowId, 1)
})
