// Tab policy (8.2.0). Automation never takes the user's attention.
//
// 8.0.1 moved every automatic tab into the user's own window as a background
// tab (active:false), so the toolbar popup stayed open. Chrome runs no
// animation frames in a hidden tab, so the Rewards pages stalled; 8.1.2 patched
// that from a timer (content/hidden-raf.ts). 8.2.0 goes one step further: all
// automatic work happens in ONE separate window that is created unfocused and
// reused, and the tab being worked on is the active tab of that window. A tab
// that is active in an uncovered window renders for real (lazy lists included),
// and the user's own window and tabs are never touched. The hidden-raf shim
// stays: a window that is covered or minimised is hidden again.
//
// Rules:
//  - Never `focused: true` for automation. A tab in the automation window is
//    created inactive and then selected with tabs.update (tabs.create with
//    active:true would focus the window). `active: true` on create is only
//    for openUserTab(), the one opener for pages the user asked to see.
//  - Never one window per tab: requests are serialised and share one window.
//  - The window id and the tabs Oreo put there live in storage.session, so a
//    service worker restart finds the window again and a stale id is dropped.
//  - If a window cannot be created the work falls back to a background tab in
//    the user's window, exactly like 8.0.1.
//  - A window is closed only when Oreo made it and every tab in it is Oreo's.
//  tests/tab-policy.test.ts scans the background sources and fails if
//  `active: true` or `focused: true` appears anywhere else.
//
// This file imports nothing: tests load it into a bare vm context.

const STATE_KEY = 'oreoAutomationWindow'
// Wide enough that Bing serves its desktop layout.
const WINDOW_WIDTH = 1100
const WINDOW_HEIGHT = 700
// Chrome refuses bounds that are less than half on screen, and a new unfocused
// window can still land on top of the user's. So it is put against the bottom
// edge of the user's window and pushed down until only 55% of its height is
// above that edge; on a maximised window the rest is below the screen.
const VISIBLE_SHARE = 0.55

interface AutomationState {
  windowId: number
  tabIds: number[]
}

let cached: AutomationState | null | undefined
let chain: Promise<unknown> = Promise.resolve()
const selfClosing = new Set<number>()

// One request at a time: two simultaneous requests must not make two windows.
function serial<T>(fn: () => Promise<T>): Promise<T> {
  const run = chain.then(fn, fn)
  chain = run.catch(() => {})
  return run
}

async function load(): Promise<AutomationState | null> {
  if (cached !== undefined) return cached
  let stored: AutomationState | null = null
  try {
    const got: Record<string, any> = await chrome.storage.session.get(STATE_KEY)
    const value = got?.[STATE_KEY]
    if (value && Number.isSafeInteger(value.windowId) && Array.isArray(value.tabIds)) {
      stored = { windowId: value.windowId, tabIds: value.tabIds.filter((id: unknown) => Number.isSafeInteger(id)) }
    }
  } catch {
    // no session storage: memory only
  }
  cached = stored
  return stored
}

async function save(state: AutomationState | null): Promise<void> {
  cached = state
  try {
    if (state) await chrome.storage.session.set({ [STATE_KEY]: { windowId: state.windowId, tabIds: state.tabIds.slice(-200) } })
    else await chrome.storage.session.remove(STATE_KEY)
  } catch {
    // memory only
  }
}

// The automation window if it still exists and is still ours, else null (and
// the stale id is forgotten).
async function liveState(): Promise<AutomationState | null> {
  const state = await load()
  if (!state) return null
  try {
    const win = await chrome.windows.get(state.windowId)
    if (win.type !== 'normal') throw new Error('not a normal window')
    const tabs = await chrome.tabs.query({ windowId: state.windowId })
    // An id can be reused: a window holding none of our tabs is somebody else's.
    if (tabs.length && !tabs.some((tab) => tab.id != null && state.tabIds.includes(tab.id))) throw new Error('not ours')
    return state
  } catch {
    await save(null)
    return null
  }
}

function own(state: AutomationState, tabId: number | undefined): AutomationState {
  if (tabId == null || state.tabIds.includes(tabId)) return state
  return { windowId: state.windowId, tabIds: state.tabIds.concat(tabId) }
}

export async function isAutomationWindow(windowId: number | undefined): Promise<boolean> {
  if (windowId == null) return false
  const state = await load()
  return !!state && state.windowId === windowId
}

// The user's own normal window; never the automation window, even when the
// user clicked it and it became the last focused one.
export async function userWindowId(): Promise<number | undefined> {
  const state = await load()
  const auto = state?.windowId
  try {
    const win = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
    if (win.id != null && win.type === 'normal' && win.id !== auto) return win.id
  } catch {
    // fall through
  }
  try {
    const all = await chrome.windows.getAll({ windowTypes: ['normal'] })
    const other = all.find((win) => win.id != null && win.type === 'normal' && win.id !== auto)
    if (other) return other.id
  } catch {
    // none
  }
  return undefined
}

// Plain background tab in the user's window (the 8.0.1 behaviour).
export async function createBackgroundTab(url: string, requireWindow = true): Promise<chrome.tabs.Tab> {
  const windowId = await userWindowId()
  if (windowId == null) {
    if (requireWindow) throw new Error('No normal browser window is available')
    return chrome.tabs.create({ url, pinned: false, active: false })
  }
  return chrome.tabs.create({ windowId, url, pinned: false, active: false })
}

async function windowBounds(): Promise<Partial<chrome.windows.CreateData>> {
  const bounds: Partial<chrome.windows.CreateData> = { width: WINDOW_WIDTH, height: WINDOW_HEIGHT }
  try {
    const id = await userWindowId()
    if (id == null) return bounds
    const ref = await chrome.windows.get(id)
    if (ref.left != null && ref.top != null && ref.width && ref.height) {
      bounds.left = Math.max(ref.left, ref.left + ref.width - WINDOW_WIDTH)
      bounds.top = Math.round(ref.top + ref.height - WINDOW_HEIGHT * VISIBLE_SHARE)
    }
  } catch {
    // default placement
  }
  return bounds
}

async function openAutomationWindow(url: string): Promise<chrome.tabs.Tab | null> {
  const bounds = await windowBounds()
  let win: chrome.windows.Window | undefined
  try {
    win = await chrome.windows.create({ url, type: 'normal', focused: false, ...bounds })
  } catch {
    // bounds refused (not enough on screen): size only, then nothing
    try {
      win = await chrome.windows.create({ url, type: 'normal', focused: false, width: WINDOW_WIDTH, height: WINDOW_HEIGHT })
    } catch {
      win = await chrome.windows.create({ url, type: 'normal', focused: false })
    }
  }
  const tab = win?.tabs?.[0]
  if (win?.id == null || tab?.id == null) {
    if (win?.id != null) await chrome.windows.remove(win.id).catch(() => {})
    return null
  }
  await save({ windowId: win.id, tabIds: [tab.id] })
  return tab
}

// Automation tab: active tab of the shared, unfocused automation window.
export function createNormalTab(url: string): Promise<chrome.tabs.Tab> {
  return serial(async () => {
    if (typeof chrome.windows?.create === "function") {
      try {
        const state = await liveState()
        if (state) {
          try {
            // Created inactive, then selected: tabs.create({active:true}) in an
            // unfocused window makes Chrome focus that window (measured on
            // Linux), tabs.update({active:true}) does not.
            const tab = await chrome.tabs.create({ windowId: state.windowId, url, pinned: false, active: false })
            await save(own(state, tab.id))
            if (tab.id != null) await chrome.tabs.update(tab.id, { active: true }).catch(() => {})
            return tab
          } catch {
            await save(null) // the window died under us: make a new one
          }
        }
        const tab = await openAutomationWindow(url)
        if (tab) return tab
      } catch (e) {
        console.warn('Automation window unavailable, using a background tab:', e)
      }
    }
    return createBackgroundTab(url)
  })
}

// A tab opened by one of our pages (a daily-set tile) lands in the same window;
// it is ours too. Wired to tabs.onCreated.
export function noteTabCreated(tab: chrome.tabs.Tab): Promise<void> {
  return serial(async () => {
    const state = await load()
    if (!state || tab.id == null || tab.windowId !== state.windowId) return
    if (tab.openerTabId != null && state.tabIds.includes(tab.openerTabId)) await save(own(state, tab.id))
  })
}

// Keep the window open while a run goes on: a blank tab holds it when its
// last working tab is about to close.
export function holdAutomationWindow(windowId: number): Promise<void> {
  return serial(async () => {
    const state = await load()
    if (!state || state.windowId !== windowId) return
    const tab = await chrome.tabs.create({ windowId, active: false })
    await save(own(state, tab.id))
  })
}

// Windows Oreo is closing on purpose: their onRemoved is not the user's doing.
export function markAutomationWindowClosing(windowId: number): void {
  selfClosing.add(windowId)
  setTimeout(() => selfClosing.delete(windowId), 30_000)
}

// Close the window once the work is over. Only a window Oreo made and only when
// every tab left in it is Oreo's (a pinned tab is kept when keepPinned is on).
// Returns true when the window was closed. A window with a foreign tab is
// forgotten, not closed.
export function releaseAutomationWindow(live: boolean, keepPinned: boolean): Promise<boolean> {
  return serial(async () => {
    const state = await load()
    if (!state || live) return false
    let tabs: chrome.tabs.Tab[]
    try {
      await chrome.windows.get(state.windowId)
      tabs = await chrome.tabs.query({ windowId: state.windowId })
    } catch {
      await save(null)
      return false
    }
    const foreign = tabs.some((tab) => tab.id == null || !state.tabIds.includes(tab.id) || (keepPinned && tab.pinned))
    if (foreign) {
      await save(null)
      return false
    }
    markAutomationWindowClosing(state.windowId)
    await save(null)
    await chrome.windows.remove(state.windowId).catch(() => {})
    return true
  })
}

// Wired to windows.onRemoved. 'user' = the window went away without Oreo
// closing it; 'self' = Oreo closed it; 'none' = not the automation window.
export async function handleAutomationWindowRemoved(windowId: number): Promise<'none' | 'self' | 'user'> {
  const state = await load()
  if (!state || state.windowId !== windowId) return 'none'
  await save(null)
  return selfClosing.has(windowId) ? 'self' : 'user'
}

// A page the user asked to see. Foreground on purpose, in the user's window.
export async function openUserTab(url: string): Promise<chrome.tabs.Tab> {
  const windowId = await userWindowId()
  if (windowId != null) return chrome.tabs.create({ windowId, url, pinned: false, active: true })
  if (typeof chrome.windows?.create === "function" && (await load())) {
    // Only the automation window exists: the page gets a window of its own.
    try {
      const win = await chrome.windows.create({ url, type: 'normal', focused: true })
      if (win?.tabs?.[0]) return win.tabs[0]
    } catch {
      // fall through
    }
  }
  return chrome.tabs.create({ url, pinned: false, active: true })
}
