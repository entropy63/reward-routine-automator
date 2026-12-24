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

// ---------- 8.3.0: the window stays behind the user's window ----------

type Ref = { left?: number; top?: number; width?: number; height?: number; state?: string; focused?: boolean }
function behind(ref: Ref, opts: { popup?: boolean; prompt?: boolean; loseFocus?: boolean; stealFocus?: boolean; refuseBounds?: boolean } = {}) {
  const fake = fakeChrome()
  Object.assign(fake.wins.get(1)!, { left: 0, top: 0, width: 1536, height: 816, state: 'normal', focused: true }, ref)
  const updates: any[] = [], opened: any[] = []
  let popups = opts.popup ? 1 : 0
  fake.api.windows.update = async (id: number, props: any) => { updates.push({ id, ...props }); popups = 0 }
  fake.api.runtime.getContexts = async () => Array.from({ length: popups }, () => ({ contextType: 'POPUP' }))
  fake.api.action = { openPopup: async (p: any) => { opened.push(p) } }
  if (opts.prompt) fake.api.windows.getAll = async (q?: any) => q?.populate
    ? [{ ...fake.wins.get(1), focused: false }, { id: 7, type: 'popup', focused: true, tabs: [{ url: 'chrome-extension://fixture/confirm.html' }] }]
    : [...fake.wins.values()]
  const create = fake.api.windows.create
  fake.api.windows.create = async (props: any) => {
    if (opts.refuseBounds && props.left != null) throw new Error('Invalid value for bounds')
    const win = await create(props)
    const stored = fake.wins.get(win.id) as any
    stored.state = props.state || 'normal'
    if (opts.loseFocus) (fake.wins.get(1) as any).focused = false // another program took over
    if (opts.stealFocus) { (fake.wins.get(1) as any).focused = false; stored.focused = true }
    return { ...win, state: stored.state }
  }
  const context = createContext({ Error, Promise, Set, JSON, Math, console, setTimeout, chrome: fake.api })
  runInContext(stripTypeScriptTypes(readFileSync(new URL('../src/background/core/normal-tabs.ts', import.meta.url), 'utf8')).replace(/^export /gm, ''), context)
  return { ...fake, updates, opened, open: () => runInContext("createNormalTab('https://rewards.bing.com/')", context) as Promise<any>, run: (c: string) => runInContext(c, context) as Promise<any> }
}

test('the window is created unfocused, fully inside the user window, which is then raised', async () => {
  for (const ref of [{}, { left: -8, top: -8, width: 1936, height: 1048 }, { left: -1920, top: 40, width: 1400, height: 900 }]) {
    const h = behind(ref)
    await h.open()
    const user = h.wins.get(1)!, props = h.log.windowCreates[0]
    assert.equal(props.focused, false)
    assert.equal(props.state, undefined)
    assert.ok(props.left > user.left! && props.top > user.top!, JSON.stringify(props))
    assert.ok(props.left + props.width < user.left! + user.width! && props.top + props.height < user.top! + user.height!, JSON.stringify(props))
    assert.ok(props.width >= 1040 && props.width <= 1100 && props.height <= 600, JSON.stringify(props))
    assert.deepEqual(JSON.parse(JSON.stringify(h.updates)), [{ id: 1, focused: true }])
  }
})

test('a narrower user window shrinks it, but never below the desktop width', async () => {
  const h = behind({ width: 1090, height: 640 })
  await h.open()
  assert.equal(h.log.windowCreates[0].width, 1058)
  assert.equal(h.log.windowCreates[0].height, 600)
})

test('no room to hide it (small or minimised user window, refused bounds): minimised, never on top', async () => {
  for (const h of [behind({ width: 900 }), behind({ height: 400 }), behind({ state: 'minimized', focused: false }), behind({}, { refuseBounds: true })]) {
    await h.open()
    assert.equal(h.log.windowCreates.at(-1).state, 'minimized')
    assert.equal(h.log.windowCreates.at(-1).focused, false)
    assert.deepEqual(h.updates, [])
  }
})

test('focus is never pulled from another program', async () => {
  for (const h of [behind({ focused: false }), behind({}, { loseFocus: true })]) {
    await h.open()
    assert.deepEqual(h.updates, [])
  }
})

test('a new window that took the focus itself is pushed back', async () => {
  const h = behind({}, { stealFocus: true })
  await h.open()
  assert.deepEqual(JSON.parse(JSON.stringify(h.updates)), [{ id: 1, focused: true }])
})

test('started from the toolbar popup: the window is raised and the popup opened again', async () => {
  const h = behind({ focused: false }, { popup: true })
  await h.open()
  assert.deepEqual(JSON.parse(JSON.stringify(h.updates)), [{ id: 1, focused: true }])
  assert.deepEqual(JSON.parse(JSON.stringify(h.opened)), [{ windowId: 1 }])
})

test('started from the routine prompt: the user window is raised', async () => {
  const h = behind({ focused: false }, { prompt: true, stealFocus: true })
  await h.open()
  assert.equal(h.updates.length, 1)
})

test('a reused window is left where it is', async () => {
  const h = behind({})
  await h.open()
  await h.open()
  assert.equal(h.log.windowCreates.length, 1)
  assert.equal(h.updates.length, 1)
})
