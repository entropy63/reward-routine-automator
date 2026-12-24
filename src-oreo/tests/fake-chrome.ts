import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'

// A small stateful fake of chrome.windows / chrome.tabs / chrome.storage.session.
export function fakeChrome(opts: { noWindows?: boolean; failWindowCreate?: boolean; lastFocusedId?: number } = {}) {
  let nextWin = 100, nextTab = 500
  const wins = new Map<number, { id: number; type: string; left?: number; top?: number; width?: number; height?: number }>()
  const tabs = new Map<number, any>()
  const log: { windowCreates: any[]; tabCreates: any[]; windowRemoves: number[]; focusCalls: number; activations: number[] } = { windowCreates: [], tabCreates: [], windowRemoves: [], focusCalls: 0, activations: [] }
  const session: Record<string, any> = {}
  wins.set(1, { id: 1, type: 'normal', left: 0, top: 0, width: 1200, height: 800 })
  tabs.set(1, { id: 1, windowId: 1, url: 'https://example.com/' })
  const tabsIn = (windowId: number) => [...tabs.values()].filter((t) => t.windowId === windowId)
  const api: any = {
    storage: { session: {
      get: async (k: string) => (k in session ? { [k]: JSON.parse(JSON.stringify(session[k])) } : {}),
      set: async (v: any) => { Object.assign(session, JSON.parse(JSON.stringify(v))) },
      remove: async (k: string) => { delete session[k] },
    } },
    runtime: { getURL: (p: string) => `chrome-extension://fixture/${p}` },
    windows: {
      getLastFocused: async () => wins.get(opts.lastFocusedId ?? 1) ?? { id: 1, type: 'normal' },
      getAll: async () => [...wins.values()],
      get: async (id: number) => { const w = wins.get(id); if (!w) throw new Error('No window with id ' + id); return w },
      create: async (props: any) => {
        log.windowCreates.push(props)
        if (opts.failWindowCreate) throw new Error('boom')
        await Promise.resolve()
        const id = nextWin++
        wins.set(id, { id, type: props.type || 'normal', left: props.left, top: props.top, width: props.width, height: props.height })
        const tab = { id: nextTab++, windowId: id, url: props.url }
        tabs.set(tab.id, tab)
        return { ...wins.get(id), tabs: [tab] }
      },
      remove: async (id: number) => { log.windowRemoves.push(id); wins.delete(id); for (const t of tabsIn(id)) tabs.delete(t.id) },
      update: async () => { log.focusCalls++ },
    },
    tabs: {
      update: async (id: number, props: any) => {
        const t = tabs.get(id); if (!t) throw new Error('no tab')
        if (props.active) { for (const o of tabsIn(t.windowId)) o.active = false; t.active = true; log.activations.push(id) }
        return t
      },
      query: async (q: any) => (q.windowId == null ? [...tabs.values()] : tabsIn(q.windowId)),
      create: async (props: any) => {
        log.tabCreates.push(props)
        if (props.windowId != null && !wins.has(props.windowId)) throw new Error('No window with id ' + props.windowId)
        // like Chrome: active:true in a window that is not focused focuses it
        if (props.active && props.windowId != null) log.focusCalls++
        const tab = { id: nextTab++, windowId: props.windowId ?? 1, url: props.url, active: !!props.active, openerTabId: props.openerTabId }
        tabs.set(tab.id, tab)
        return tab
      },
    },
  }
  if (opts.noWindows) delete api.windows.create
  return { api, wins, tabs, log, session, closeWindowBehindOurBack: (id: number) => { wins.delete(id); for (const t of tabsIn(id)) tabs.delete(t.id) } }
}

export function loadNormalTabs(fake = fakeChrome()) {
  const context = createContext({ Error, Promise, Set, JSON, console, setTimeout, chrome: fake.api })
  const src = readFileSync(new URL('../src/background/core/normal-tabs.ts', import.meta.url), 'utf8')
  runInContext(stripTypeScriptTypes(src).replace(/^export /gm, ''), context)
  return { ...fake, run: (code: string) => runInContext(code, context) as Promise<any> }
}

