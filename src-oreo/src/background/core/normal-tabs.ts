// Tab policy (8.0.1). Automation never takes the user's attention: every tab a
// read, claim, search or routine step opens is a BACKGROUND tab (active: false)
// inside the user's normal window, and no code path focuses a window. An active
// tab or a focused window closes the toolbar popup, which is the bug Ali hit on
// first use of 8.0.0 (every popup action opened a foreground tab).
//
// The ONLY place allowed to open a foreground tab is openUserTab(), for pages
// the user explicitly asked to see (Open dashboard, Bing Rewards, a redeem page
// they chose, the confirmed Redeem press). tests/tab-policy.test.ts scans the
// background sources and fails if `active: true` or `focused: true` appears
// anywhere else.

async function normalWindowId(): Promise<number> {
  const window = await chrome.windows.getLastFocused({ windowTypes: ['normal'] })
  if (window.id == null || window.type !== 'normal') throw new Error('No normal browser window is available')
  return window.id
}

// Automation tab: background, never selected, never focuses the window.
export async function createNormalTab(url: string): Promise<chrome.tabs.Tab> {
  return chrome.tabs.create({ windowId: await normalWindowId(), url, pinned: false, active: false })
}

// A page the user asked to see. Foreground on purpose.
export async function openUserTab(url: string): Promise<chrome.tabs.Tab> {
  return chrome.tabs.create({ url, pinned: false, active: true })
}
