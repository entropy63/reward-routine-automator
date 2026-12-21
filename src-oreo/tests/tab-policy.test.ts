import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'
import { join } from 'node:path'

// 8.0.1: every popup action opened a foreground tab and closed the popup.
// Automation must only ever create background tabs and never focus a window.

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? sources(path) : /\.tsx?$/.test(name) ? [path] : []
  })
}

test('only openUserTab() in normal-tabs.ts may use active:true or focused:true', () => {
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

function loadNormalTabs() {
  const created: any[] = []
  const calls: string[] = []
  const context = createContext({ Error, chrome: {
    windows: { getLastFocused: async () => ({ id: 3, type: 'normal' }), update: async () => { calls.push('windows.update') } },
    tabs: { create: async (props: any) => { created.push(props); return { id: 9, windowId: props.windowId } } },
  } })
  const src = readFileSync(new URL('../src/background/core/normal-tabs.ts', import.meta.url), 'utf8')
  runInContext(stripTypeScriptTypes(src).replace(/^export /gm, ''), context)
  return { created, calls, run: (code: string) => runInContext(code, context) as Promise<any> }
}

test('createNormalTab always opens a background tab in the normal window', async () => {
  const h = loadNormalTabs()
  await h.run("createNormalTab('https://rewards.bing.com/')")
  assert.deepEqual(JSON.parse(JSON.stringify(h.created)), [{ windowId: 3, url: 'https://rewards.bing.com/', pinned: false, active: false }])
  assert.deepEqual(h.calls, [])
})

test('openUserTab is the one foreground opener', async () => {
  const h = loadNormalTabs()
  await h.run("openUserTab('https://rewards.bing.com/')")
  assert.equal(h.created[0].active, true)
})
