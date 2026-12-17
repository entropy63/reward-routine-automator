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

// Called when the person closes the routine's own window (or, in "current"
// mode, its work tab) while it is in use. The runner treats that as Stop.
export function onWorkspaceClosedByUser(handler: () => void): void {
  onUserClosed = handler
}

const SESSION_KEY = 'workspace'

async function persist(): Promise<void> {
  await chrome.storage.session.set({
    [SESSION_KEY]: space ? { ...space, extraTabs: [...space.extraTabs] } : null,
  })
}

// After a worker restart: pick the workspace back up if its tab still exists.
export async function restoreWorkspace(): Promise<void> {
  const got = (await chrome.storage.session.get(SESSION_KEY))[SESSION_KEY] as (Omit<Space, 'extraTabs'> & { extraTabs: number[] }) | null | undefined
  if (!got) return
  try {
    await chrome.tabs.get(got.tabId)
    space = { ...got, extraTabs: new Set(got.extraTabs || []) }
  } catch {
    space = null
    await persist()
  }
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
  if (space && (await tabAlive(space.tabId))) {
    await chrome.tabs.update(space.tabId, { url, active: true })
    return space.tabId
  }
  space = null
  if (mode === 'separate') {
    try {
      const win = await chrome.windows.create({ url, focused: false, type: 'normal', width: 1280, height: 900 })
      const tabId = win?.tabs?.[0]?.id
      if (win?.id != null && tabId != null) {
        space = { mode, windowId: win.id, tabId, extraTabs: new Set(), ownsWindow: true }
        await persist()
        return tabId
      }
    } catch (e) {
      console.warn('separate window failed, using the current window', e)
    }
  }
  const last = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
  if (last.id == null) throw new Error('No browser window is open')
  const tab = await chrome.tabs.create({ windowId: last.id, url, active: true })
  if (tab.id == null) throw new Error('Could not open a tab')
  space = { mode: 'current', windowId: last.id, tabId: tab.id, extraTabs: new Set(), ownsWindow: false }
  await persist()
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
    }
  })
  chrome.tabs.onRemoved.addListener((tabId) => {
    if (!space) return
    if (tabId === space.tabId && space.mode === 'current') {
      space = null
      onUserClosed?.()
    } else space.extraTabs.delete(tabId)
    void persist()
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
// false on timeout or when the tab went away.
export async function waitForLoad(tabId: number, timeoutMs = 30000): Promise<boolean> {
  const until = Date.now() + timeoutMs
  // Give a just-issued navigation a moment to leave the previous "complete".
  await sleep(300)
  while (Date.now() < until) {
    try {
      const tab = await chrome.tabs.get(tabId)
      if (tab.status === 'complete') return true
    } catch {
      return false
    }
    await sleep(250)
  }
  return false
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
