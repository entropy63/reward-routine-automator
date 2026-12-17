// The workspace: every tab the routine opens lives in one place, so cleanup is
// a single call and nothing is left behind in the user's own windows.
//
// "separate" (default): one unfocused browser window holds the routine's tab.
//   Tiles that open new tabs open them in that same window. Closing the
//   window at the end (or on Stop) removes everything, and also cancels any
//   in-page work instantly.
// "current": one tab opens in the last focused window, is selected there while
//   the routine works, and is tracked by id with the tabs it spawns.
//
// The work tab is made the active tab of its window, because Rewards and Bing
// throttle or ignore input in hidden tabs, but the window is never focused.
// Every tab the routine owns is muted (activities can autoplay) and exempt
// from Memory Saver's automatic discarding, which would reload it mid-step.
//
// Ownership is the whole safety rule: only the work tab, the tabs it opens
// and (in "separate" mode) the routine's own window are ever closed. If the
// person closes the work tab or the routine window, the run stops and the
// rest of what it opened goes too; a worker that restarts and finds its work
// tab gone closes what is left.

import type { WorkWindow } from '../shared/settings.ts'

interface Space {
  mode: WorkWindow
  windowId: number
  tabId: number
  extraTabs: Set<number>
  ownsWindow: boolean
}

let space: Space | null = null
let onUserClosed: (() => void) | null = null

// Open while a run may use the workspace. The runner closes it the moment a
// run ends (Stop, the window closed, a stuck run), so a step that is still
// unwinding cannot open a new routine window or tab after the cleanup.
let open = false
export function setWorkspaceOpen(value: boolean): void {
  open = value
}
const closedError = () => new Error('the run was stopped')

// Called when the person closes the routine's own window (or its work tab)
// while it is in use. The runner treats that as Stop.
export function onWorkspaceClosedByUser(handler: () => void): void {
  onUserClosed = handler
}

const SESSION_KEY = 'workspace'

async function persist(): Promise<void> {
  await chrome.storage.session.set({
    [SESSION_KEY]: space ? { ...space, extraTabs: [...space.extraTabs] } : null,
  })
}

// Muted, and never discarded by Memory Saver while the routine needs it.
async function protect(tabId: number): Promise<void> {
  await chrome.tabs.update(tabId, { autoDiscardable: false, muted: true }).catch(() => {})
}

// After a worker restart: pick the workspace back up if its tab still exists,
// otherwise close whatever the routine had opened besides it.
export async function restoreWorkspace(): Promise<void> {
  const got = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as (Omit<Space, 'extraTabs'> & { extraTabs: number[] }) | null | undefined
  if (!got) return
  if (await tabAlive(got.tabId)) {
    space = { ...got, extraTabs: new Set(got.extraTabs || []) }
    return
  }
  space = null
  await persist()
  if (got.ownsWindow) await chrome.windows.remove(got.windowId).catch(() => {})
  else if (got.extraTabs?.length) await chrome.tabs.remove(got.extraTabs).catch(() => {})
}

export function hasWorkspace(): boolean {
  return space != null
}

async function tabAlive(tabId: number): Promise<boolean> {
  try {
    await chrome.tabs.get(tabId)
    return true
  } catch {
    return false
  }
}

export async function workTab(url: string, mode: WorkWindow): Promise<number> {
  if (!open) throw closedError()
  if (space && (await tabAlive(space.tabId))) {
    await chrome.tabs.update(space.tabId, { url, active: true })
    return space.tabId
  }
  // The work tab is gone (closed between steps): drop what is left of it.
  if (space) await closeWorkspace()
  if (mode === 'separate') {
    try {
      const win = await chrome.windows.create({ url, focused: false, type: 'normal', width: 1280, height: 900 })
      const tabId = win?.tabs?.[0]?.id
      if (win?.id != null && !open) {
        // The run ended while the window was opening.
        await chrome.windows.remove(win.id).catch(() => {})
        throw closedError()
      }
      if (win?.id != null && tabId != null) {
        space = { mode, windowId: win.id, tabId, extraTabs: new Set(), ownsWindow: true }
        await persist()
        await protect(tabId)
        return tabId
      }
    } catch (e) {
      if (!open) throw e
      console.warn('separate window failed, using the current window', e)
    }
  }
  const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
  if (last.id == null) throw new Error('No browser window is open')
  const tab = await chrome.tabs.create({ windowId: last.id, url, active: true })
  if (tab.id == null) throw new Error('Could not open a tab')
  if (!open) {
    await chrome.tabs.remove(tab.id).catch(() => {})
    throw closedError()
  }
  space = { mode: 'current', windowId: last.id, tabId: tab.id, extraTabs: new Set(), ownsWindow: false }
  await persist()
  await protect(tab.id)
  return tab.id
}

// Tiles open their activity in new tabs; claim every tab opened from the work
// tab (or inside the work window) so it is closed with the workspace.
export function watchSpawnedTabs(): void {
  chrome.tabs.onCreated.addListener((tab) => {
    if (!space || tab.id == null) return
    if (tab.openerTabId === space.tabId || (space.ownsWindow && tab.windowId === space.windowId)) {
      space.extraTabs.add(tab.id)
      void persist()
      void protect(tab.id)
    }
  })
  chrome.tabs.onRemoved.addListener((tabId, info) => {
    if (!space) return
    if (tabId === space.tabId) {
      // The work tab closed under the run: the person closed it, or its window.
      const s = space
      space = null
      void persist()
      if (s.ownsWindow && !info.isWindowClosing) void chrome.windows.remove(s.windowId).catch(() => {})
      else if (!s.ownsWindow && s.extraTabs.size) void chrome.tabs.remove([...s.extraTabs]).catch(() => {})
      onUserClosed?.()
    } else if (space.extraTabs.delete(tabId)) {
      void persist()
    }
  })
  // A tab Chrome swaps for another keeps its role under the new id.
  chrome.tabs.onReplaced.addListener((added, removed) => {
    if (!space) return
    if (space.tabId === removed) space.tabId = added
    else if (space.extraTabs.delete(removed)) space.extraTabs.add(added)
    else return
    void persist()
    void protect(added)
  })
  chrome.windows.onRemoved.addListener((windowId) => {
    if (space?.ownsWindow && space.windowId === windowId) {
      space = null
      void persist()
      onUserClosed?.()
    }
  })
}

export function spawnedCount(): number {
  return space ? space.extraTabs.size : 0
}

// After tiles were clicked: the activities need time to load and register
// before their tabs close. Waits at least MIN_AFTER_CLICK_MS after the last
// click (Gingerbread's live-proven 3 s settle plus 4 s grace), and until every
// spawned tab has finished loading and had GRACE_AFTER_LOAD_MS since, but
// never longer than MAX_AFTER_CLICK_MS.
const MIN_AFTER_CLICK_MS = 7500
const GRACE_AFTER_LOAD_MS = 3000
const MAX_AFTER_CLICK_MS = 20000

export async function settleSpawnedTabs(lastClickAt: number, checkpoint: () => void = () => {}): Promise<void> {
  const loadedAt = new Map<number, number>()
  for (;;) {
    checkpoint()
    const now = Date.now()
    const ids = space ? [...space.extraTabs] : []
    let settled = true
    for (const id of ids) {
      let status: string | undefined
      try {
        status = (await chrome.tabs.get(id)).status
      } catch {
        continue // closed by itself
      }
      if (status === 'complete') {
        if (!loadedAt.has(id)) loadedAt.set(id, now)
        if (now - loadedAt.get(id)! < GRACE_AFTER_LOAD_MS) settled = false
      } else {
        loadedAt.delete(id)
        settled = false
      }
    }
    const since = now - lastClickAt
    if ((settled && since >= MIN_AFTER_CLICK_MS) || since >= MAX_AFTER_CLICK_MS) return
    await sleep(250)
  }
}

export async function closeSpawnedTabs(): Promise<void> {
  if (!space || !space.extraTabs.size) return
  const ids = [...space.extraTabs]
  space.extraTabs.clear()
  await persist()
  await chrome.tabs.remove(ids).catch(() => {})
}

export async function closeWorkspace(): Promise<void> {
  const s = space
  space = null
  await persist()
  if (!s) return
  if (s.ownsWindow) {
    await chrome.windows.remove(s.windowId).catch(() => {})
  } else {
    await chrome.tabs.remove([s.tabId, ...s.extraTabs]).catch(() => {})
  }
}

// Resolves when the tab finished loading (or after `timeoutMs`). Returns
// false on timeout or when the tab went away. A navigation issued through
// chrome.tabs (workTab) reports "loading" as soon as the call returns, so no
// head start is needed before the first look.
export async function waitForLoad(tabId: number, timeoutMs = 30000): Promise<boolean> {
  const until = Date.now() + timeoutMs
  for (;;) {
    try {
      const tab = await chrome.tabs.get(tabId)
      if (tab.status === 'complete' && !tab.pendingUrl) return true
    } catch {
      return false
    }
    if (Date.now() >= until) return false
    await sleep(100)
  }
}

// True once the tab has started a navigation away from `fromUrl` (or is
// loading anything), e.g. Bing moving on to the visual search results.
export async function tabNavigatedSince(tabId: number, fromUrl: string): Promise<boolean> {
  const href = (u: string) => {
    try { return new URL(u).href } catch { return u }
  }
  try {
    const tab = await chrome.tabs.get(tabId)
    return tab.status === 'loading' || href(tab.pendingUrl || tab.url || '') !== href(fromUrl)
  } catch {
    return false
  }
}

export async function tabUrl(tabId: number): Promise<URL | null> {
  try {
    const tab = await chrome.tabs.get(tabId)
    return new URL(tab.pendingUrl || tab.url || '')
  } catch {
    return null
  }
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms))
}

// The current work tab, when it is still open and on one of `hosts`.
export async function existingWorkTab(hosts: string[]): Promise<number | null> {
  if (!space) return null
  const url = await tabUrl(space.tabId)
  if (!url) return null
  return hosts.some((h) => url.hostname === h || url.hostname.endsWith('.' + h)) ? space.tabId : null
}
