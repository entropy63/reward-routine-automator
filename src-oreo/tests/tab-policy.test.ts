import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'
import { join } from 'node:path'

// 8.0.1: every popup action opened a foreground tab and closed the popup.
// Automation must only ever create background tabs and never focus its window.
// 8.3.0: the one exception is raising the user's own window again after the
// automation window appears (see automation-window-lifecycle.test.ts).

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

test('only normal-tabs.ts may use active:true or focused:true', () => {
  const root = new URL('../src/background', import.meta.url).pathname
  const offenders: string[] = []
  for (const file of sources(root)) {
    if (file.endsWith('core/normal-tabs.ts') || file.includes('/pure/')) continue // pure/ never touches chrome
    const code = readFileSync(file, 'utf8').split('\n').filter((l) => !/^\s*(\/\/|\*)/.test(l)).join('\n')
    if (/active:\s*true|focused:\s*true|windows\.update\(/.test(code)) offenders.push(file)
  }
  assert.deepEqual(offenders, [])
})

test('only the user-facing openers call openUserTab', () => {
  const root = new URL('../src/background', import.meta.url).pathname
  const users = sources(root).filter((f) => !f.endsWith('core/normal-tabs.ts') && /openUserTab\(/.test(readFileSync(f, 'utf8')))
    .map((f) => f.slice(root.length + 1)).sort()
  assert.deepEqual(users, ['index.ts', 'readers/redeem-catalog.ts', 'readers/redeem.ts'])
})

import { fakeChrome, loadNormalTabs } from './fake-chrome.ts'

test('createNormalTab opens an unfocused, wide automation window, active tab inside it', async () => {
  const h = loadNormalTabs()
  const tab = await h.run("createNormalTab('https://rewards.bing.com/')")
  assert.equal(h.log.windowCreates.length, 1)
  const props = h.log.windowCreates[0]
  assert.equal(props.focused, false)
  assert.equal(props.type, 'normal')
  assert.ok(props.width >= 1024, 'wide enough for the desktop layout')
  assert.equal(tab.windowId, h.log.windowCreates.length ? tab.windowId : -1)
  assert.equal(h.log.focusCalls, 0)
})

test('the automation window is reused, and the new tab is selected in it without focusing it', async () => {
  const h = loadNormalTabs()
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  const b = await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(h.log.windowCreates.length, 1)
  assert.equal(b.windowId, a.windowId)
  assert.deepEqual(JSON.parse(JSON.stringify(h.log.tabCreates.at(-1))), { windowId: a.windowId, url: 'https://www.bing.com/', pinned: false, active: false })
  assert.equal(h.log.activations.at(-1), b.id, 'selected with tabs.update, which does not focus the window')
  assert.equal(h.log.focusCalls, 0)
})

test('simultaneous requests share one window', async () => {
  const h = loadNormalTabs()
  const tabs = await h.run("Promise.all([createNormalTab('https://a.bing.com/'), createNormalTab('https://b.bing.com/'), createNormalTab('https://c.bing.com/')])")
  assert.equal(h.log.windowCreates.length, 1)
  assert.equal(new Set(tabs.map((t: any) => t.windowId)).size, 1)
})

test('a stale stored window id is dropped and a new window made', async () => {
  const h = loadNormalTabs()
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  h.closeWindowBehindOurBack(a.windowId)
  const b = await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(h.log.windowCreates.length, 2)
  assert.notEqual(b.windowId, a.windowId)
})

test('the id survives a service worker restart (loaded from session storage)', async () => {
  const first = loadNormalTabs()
  const a = await first.run("createNormalTab('https://rewards.bing.com/')")
  // a new worker: fresh module state, same browser
  const context = createContext({ Error, Promise, Set, JSON, console, setTimeout, chrome: first.api })
  runInContext(stripTypeScriptTypes(readFileSync(new URL('../src/background/core/normal-tabs.ts', import.meta.url), 'utf8')).replace(/^export /gm, ''), context)
  const b = await runInContext("createNormalTab('https://www.bing.com/')", context)
  assert.equal(first.log.windowCreates.length, 1)
  assert.equal(b.windowId, a.windowId)
})

test('a window id reused by a foreign window is not ours', async () => {
  const h = loadNormalTabs()
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  for (const t of [...h.tabs.values()]) if (t.windowId === a.windowId) h.tabs.delete(t.id)
  h.tabs.set(900, { id: 900, windowId: a.windowId, url: 'https://news.example/' })
  await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(h.log.windowCreates.length, 2)
})

test('falls back to a background tab in the user window when no window can be made', async () => {
  for (const opts of [{ failWindowCreate: true }, { noWindows: true }]) {
    const h = loadNormalTabs(fakeChrome(opts))
    const tab = await h.run("createNormalTab('https://rewards.bing.com/')")
    assert.equal(tab.windowId, 1)
    assert.deepEqual(JSON.parse(JSON.stringify(h.log.tabCreates.at(-1))), { windowId: 1, url: 'https://rewards.bing.com/', pinned: false, active: false })
  }
})

test('openUserTab opens in the user window even when the automation window was last focused', async () => {
  const h = loadNormalTabs(fakeChrome())
  const auto = await h.run("createNormalTab('https://rewards.bing.com/')")
  h.api.windows.getLastFocused = async () => h.wins.get(auto.windowId)
  const tab = await h.run("openUserTab('https://rewards.bing.com/')")
  assert.equal(tab.windowId, 1)
  assert.equal(h.log.tabCreates.at(-1).active, true)
  assert.equal(await h.run('userWindowId()'), 1)
})

test('release closes a window that only holds our tabs, but not one with a foreign or pinned tab', async () => {
  const h = loadNormalTabs()
  await h.run("createNormalTab('https://rewards.bing.com/')")
  assert.equal(await h.run('releaseAutomationWindow(true, true)'), false, 'a live run keeps it')
  assert.equal(await h.run('releaseAutomationWindow(false, true)'), true)
  assert.equal(h.log.windowRemoves.length, 1)

  const g = loadNormalTabs()
  const a = await g.run("createNormalTab('https://rewards.bing.com/')")
  g.tabs.set(901, { id: 901, windowId: a.windowId, url: 'https://mine.example/' }) // Ali put a tab there
  assert.equal(await g.run('releaseAutomationWindow(false, true)'), false)
  assert.equal(g.log.windowRemoves.length, 0)
  await g.run("createNormalTab('https://www.bing.com/')")
  assert.equal(g.log.windowCreates.length, 2, 'it is forgotten, so the next job gets a fresh window')
})

test('a child tab opened by our page counts as ours', async () => {
  const h = loadNormalTabs()
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  const child = { id: 700, windowId: a.windowId, url: 'https://www.bing.com/x', openerTabId: a.id }
  h.tabs.set(700, child)
  await h.run('noteTabCreated(' + JSON.stringify(child) + ')')
  assert.equal(await h.run('releaseAutomationWindow(false, true)'), true)
})

test('window removal: Oreo closing it is self, the user closing it is user, others are none', async () => {
  const h = loadNormalTabs()
  const a = await h.run("createNormalTab('https://rewards.bing.com/')")
  assert.equal(await h.run('handleAutomationWindowRemoved(1)'), 'none')
  assert.equal(await h.run(`handleAutomationWindowRemoved(${a.windowId})`), 'user')
  const b = await h.run("createNormalTab('https://rewards.bing.com/')")
  await h.run('releaseAutomationWindow(false, true)')
  assert.equal(await h.run(`handleAutomationWindowRemoved(${b.windowId})`), 'none', 'already forgotten when Oreo closed it')
  const c = await h.run("createNormalTab('https://rewards.bing.com/')")
  await h.run(`markAutomationWindowClosing(${c.windowId})`)
  assert.equal(await h.run(`handleAutomationWindowRemoved(${c.windowId})`), 'self')
})

test('with the user in another program, no window is focused or updated', async () => {
  const h = loadNormalTabs()
  await h.run("createNormalTab('https://rewards.bing.com/')")
  await h.run("createNormalTab('https://www.bing.com/')")
  assert.equal(h.log.focusCalls, 0)
})
