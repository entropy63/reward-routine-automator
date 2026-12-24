// The redeem browser's worker side: the whole-catalog read, the on-demand item
// detail read (values, cost, stock), the Redeem press and the "Set as goal"
// write. Sits next to readers/redeem.ts, which keeps the Overwatch-only watch
// untouched. Every page-side half is in injections/redeem-catalog-read.ts and
// every parse/verdict is in pure/redeem-catalog.ts.
//
// Safety, in one place: the readers click value buttons only (selection). The
// single function that presses "Redeem now" is redeemItem, reached only from
// the popup/dashboard after the extension's own "Spend X pts on Y?" confirm,
// and it presses nothing else — Bing's final confirm and any address/e-mail
// steps stay with the user (the tab is foreground and never closed by us).
// Nothing here has been run against the live site; see the report.

import { beginActivity, endActivity, currentStopEpoch, readRunState } from '../core/run-state.ts'
import { sleep } from '../core/delays.ts'
import { closeTabs, waitForTabComplete } from '../core/tabs.ts'
import { holdKeepAlive, releaseKeepAlive } from '../core/keepalive.ts'
import { setLastRedeemLog } from '../core/log.ts'
import { createNormalTab, openUserTab } from '../core/normal-tabs.ts'
import { getSettings, saveSettings } from '../../shared/settings.ts'
import { KEYS, getLocal, setLocal } from '../../shared/storage.ts'
import { withDeadline } from '../pure/search-recovery.ts'
import { redeemRefusalDetail } from '../pure/redeem-news.ts'
import {
  buildItem, mergeItems, goalPatch, goalSig, goalMatches, skuFromHref, detailFresh, keepMissed, pricedCount, DETAIL_VERSION,
} from '../pure/redeem-catalog.ts'
import type { CatalogItem, RedeemCatalogDoc, SkuDetail, SkuValue } from '../pure/redeem-catalog.ts'
import { readCatalogCards, readSkuValues, pressRedeemNow, pressBingGoalButton } from '../injections/redeem-catalog-read.ts'
import { READ_RUN_GUARDS } from './stats.ts'

const BASE = 'https://rewards.bing.com'
const HYDRATION_MS = 12000
// One item page: every value is selected in turn, so a long list needs time.
const ITEM_READ_MS = 28000
// How long a read waits for another redeem read before it gives up.
const QUEUE_MS = 110000
// Used only when the /redeem page shows no Gift cards link.
const DEFAULT_SHOP_PATH = '/redeem/sa/shop'

// Only ever open our own Rewards origin, whatever string the UI sent.
export function itemUrl(href: string): string | null {
  try {
    const u = new URL(String(href || ''), BASE + '/')
    if (u.origin !== BASE || !u.pathname.startsWith('/redeem/')) return null
    return u.toString()
  } catch { return null }
}

async function emptyDoc(): Promise<RedeemCatalogDoc> {
  const prev = await getLocal<RedeemCatalogDoc>(KEYS.redeemCatalog)
  return prev && Array.isArray(prev.items) ? prev : { at: 0, items: [], details: {} }
}

// One read at a time (shared guard with the Overwatch watch: both open
// /redeem tabs). Marks the run as an activity so Stop covers it, holds the
// worker awake, closes only the tab it opened. The tab is a BACKGROUND tab
// (active:false): an active tab closes the open popup (Chrome closes an
// action popup when the active tab changes), and these reads run from it.
// Another redeem read is running: wait for it instead of failing, unless the
// user presses Stop meanwhile.
async function waitForTurn(label: string): Promise<boolean> {
  holdKeepAlive()
  try {
    const epoch = await withDeadline(currentStopEpoch(), 2000, `${label} queue`)
    const until = Date.now() + QUEUE_MS
    while (READ_RUN_GUARDS.redeem) {
      if (Date.now() >= until) { console.warn(`${label}: another redeem read is still running.`); return false }
      await sleep(400)
      if ((await withDeadline(currentStopEpoch(), 2000, `${label} queue`)) !== epoch) return false
    }
    return true
  } catch (e) {
    console.warn(`${label} could not wait its turn:`, e)
    return false
  } finally { releaseKeepAlive() }
}

async function ownedRead<T>(label: string, url: string, body: (tabId: number, live: () => Promise<void>) => Promise<T>): Promise<T | null> {
  if (READ_RUN_GUARDS.redeem && !(await waitForTurn(label))) return null
  READ_RUN_GUARDS.redeem = true
  holdKeepAlive()
  const deadline = Date.now() + 100000
  let epoch: number | null = null
  let tabId: number | null = null
  const live = async (): Promise<void> => {
    if (Date.now() >= deadline) throw new Error(`${label} deadline exceeded`)
    if (epoch != null && (await withDeadline(currentStopEpoch(), 2000, `${label} stop check`)) !== epoch) throw new Error(`${label} stopped`)
  }
  try {
    epoch = await withDeadline(beginActivity(label), 5000, `${label} start`)
    const tab = await withDeadline(createNormalTab(url), 10000, `${label} tab`)
    tabId = tab.id ?? null
    if (tabId == null) throw new Error('tab without id')
    await live()
    await withDeadline(waitForTabComplete(tabId, 15000), 16000, `${label} load`)
    await live()
    return await body(tabId, live)
  } catch (e) {
    console.warn(`${label} failed:`, e)
    await setLastRedeemLog(`${label} failed: ${e instanceof Error ? e.message : String(e)}`, false).catch(() => {})
    return null
  } finally {
    try {
      const stopped = epoch != null && (await withDeadline(currentStopEpoch(), 2000, 'stop check').catch(() => epoch)) !== epoch
      if (tabId != null && !stopped) {
        const settings = await withDeadline(getSettings(), 2000, 'settings')
        await withDeadline(closeTabs([tabId], settings.keepPinnedTabs, epoch ?? undefined), 5000, 'close')
      }
    } catch (e) { console.warn(`${label} cleanup failed:`, e) }
    await withDeadline(endActivity(label), 2000, 'end').catch(console.warn)
    READ_RUN_GUARDS.redeem = false
    releaseKeepAlive()
  }
}

async function goTo(tabId: number, url: string): Promise<void> {
  await chrome.tabs.update(tabId, { url })
  // tabs.update resolves before the navigation starts; without this beat an
  // immediate load wait can see the OLD page still "complete".
  await sleep(1500)
  await withDeadline(waitForTabComplete(tabId, 15000), 16000, 'Catalog page load')
}

// ---------- whole-catalog read ----------

let catalogInFlight: Promise<void> | null = null
export function refreshRedeemCatalog(): Promise<void> {
  if (catalogInFlight) return catalogInFlight
  const run = collectCatalog().finally(() => { if (catalogInFlight === run) catalogInFlight = null })
  catalogInFlight = run
  return run
}

async function collectCatalog(): Promise<void> {
  await ownedRead('Redeem catalog', `${BASE}/redeem`, async (tabId, live) => {
    const all: CatalogItem[] = []
    let hidden = false
    let unread = 0
    // Returns the cards read (only kept when keep is true) and the section links.
    const read = async (keep: boolean): Promise<{ href: string; kind: string }[]> => {
      await live()
      const [injection] = await withDeadline(
        chrome.scripting.executeScript({ target: { tabId }, func: readCatalogCards, args: [HYDRATION_MS + 6000] }),
        HYDRATION_MS + 15000, 'Catalog reader')
      const result = (injection && injection.result) as { cards?: { text: string; href: string; disabled: boolean }[]; sections?: { href: string; kind: string }[]; dump?: string } | null
      if (keep) {
        for (const card of (result && result.cards) || []) {
          const item = buildItem({ ...card, category: 'shop' })
          if (item) all.push(item)
          else if (skuFromHref(card.href)) unread++
        }
        if (!(result && result.cards && result.cards.length)) console.warn('Redeem catalog: no cards on the gift-card page.', result && result.dump)
      }
      if (keep && result && (result as { hidden?: boolean }).hidden) hidden = true
      return (result && result.sections) || []
    }

    // Scope (6.12.0): ONLY the Gift cards page, /redeem/<region>/shop. The
    // /redeem landing page is read just for its nav links, so the region is
    // taken from the page, not hard-coded; sa is the fallback. Featured, Donate
    // and Sweepstakes cards are never kept. readCatalogCards scrolls to the
    // bottom until the card count holds, so a lazily loaded list is complete.
    const nav = await read(false)
    const shop = nav.find((section) => section.kind === 'shop')
    const shopUrl = itemUrl(shop ? shop.href : DEFAULT_SHOP_PATH) || `${BASE}${DEFAULT_SHOP_PATH}`
    await goTo(tabId, shopUrl)
    await read(true)

    const items = mergeItems(all)
    if (!items.length) {
      await setLastRedeemLog('The catalog read found no cards — kept the last read.', false)
      return
    }
    const prev = await emptyDoc()
    const incomplete = hidden && items.length < prev.items.length
    const now = Date.now()
    const list = keepMissed(items, prev, incomplete, now)
    await setLocal(KEYS.redeemCatalog, { at: now, items: list, details: prev.details || {} })
    const kept = list.length - items.length
    await setLastRedeemLog(`Read ${items.length} catalog item(s) from the gift-card page.${kept ? ` The page loaded fewer than before, so ${kept} from earlier reads were kept.` : ''}${unread ? ` ${unread} card(s) could not be understood.` : ''}`, true)
  })
}

// ---------- item detail read ----------

type ItemRead = { ok: boolean; detail?: SkuDetail; cached?: boolean; error?: string }
type PageRead = { title?: string; values?: { label: string; points: number | null; available: boolean; href: string }[]; expected?: number; dump?: string; pickerHinted?: boolean; hidden?: boolean } | null

// Two asks for the same item share one read.
const itemInFlight = new Map<string, Promise<ItemRead>>()
export function readRedeemItem(href: string, refresh = false): Promise<ItemRead> {
  const running = itemInFlight.get(href)
  if (running) return running
  const run = collectItem(href, refresh).finally(() => { if (itemInFlight.get(href) === run) itemInFlight.delete(href) })
  itemInFlight.set(href, run)
  return run
}

async function collectItem(href: string, refresh: boolean): Promise<ItemRead> {
  const url = itemUrl(href)
  if (!url) return { ok: false, error: 'No page to read.' }
  const key = skuFromHref(url) || href
  const doc = await emptyDoc()
  const cached = doc.details[key]
  if (!refresh && detailFresh(cached, Date.now())) return { ok: true, detail: cached, cached: true }

  // Reads would take turns with a routine's own steps and break them, so an
  // item waits only behind another redeem read.
  if (!READ_RUN_GUARDS.redeem) {
    const state = await readRunState()
    if (state.batch || state.routine || state.activity) {
      const error = 'Finish or stop the current run first, then open this again.'
      return cached ? { ok: true, detail: cached, cached: true, error } : { ok: false, error }
    }
  }

  const detail = await ownedRead('Redeem item', url, async (tabId, live) => {
    await live()
    const [injection] = await withDeadline(
      chrome.scripting.executeScript({ target: { tabId }, func: readSkuValues, args: [ITEM_READ_MS] }),
      ITEM_READ_MS + 7000, 'Item reader')
    let read = (injection && injection.result) as PageRead
    const short = (r: PageRead): boolean => !!r && pricedCount(r.values) < (r.expected ?? 0)
    // A page that announces "Select an option" but showed no buttons, or a hidden
    // tab that gave a single value, is an incomplete render, not a one-value item:
    // reload once and read again with the full budget (8.0.1).
    if (read && (read.pickerHinted || (read.hidden && (read.values || []).length <= 1) || short(read))) {
      console.warn('Redeem item: incomplete render (hidden tab or picker not mounted); reloading once.')
      await live()
      await chrome.tabs.reload(tabId)
      await sleep(1500)
      await withDeadline(waitForTabComplete(tabId, 15000), 16000, 'Item reload')
      await live()
      const [again] = await withDeadline(
        chrome.scripting.executeScript({ target: { tabId }, func: readSkuValues, args: [ITEM_READ_MS] }),
        ITEM_READ_MS + 7000, 'Item reader (retry)')
      const second = (again && again.result) as PageRead
      if (second && pricedCount(second.values) >= pricedCount(read.values)) read = second
    }
    const values: SkuValue[] = ((read && read.values) || []).map((v) => ({ ...v, sku: skuFromHref(v.href) }))
    if (!values.some((v) => v.points != null)) {
      console.warn('Redeem item: no prices read.', read && read.dump)
      await setLastRedeemLog('The item page showed no price — kept the last read.', false, (read && read.dump) || '')
      return null
    }
    const fresh = await emptyDoc()
    const stored = fresh.details[key]
    const partial = short(read) || !!(read && read.pickerHinted)
    // Never swap a fuller stored list for a read that is known, or likely
    // (one value from a hidden tab), to be cut short.
    if (stored && pricedCount(stored.values) > pricedCount(values) && (partial || (read && read.hidden && values.length <= 1))) {
      await setLastRedeemLog(`Only ${pricedCount(values)} value(s) loaded for ${stored.title || 'the item'} — kept the ${stored.values.length} from the last read.`, false)
      return null
    }
    const next: SkuDetail = { at: Date.now(), v: DETAIL_VERSION, title: (read && read.title) || '', values, ...(partial ? { partial: true } : {}) }
    // Every value's own sku keys the same detail, so opening a sibling value
    // from the list hits the cache too.
    const details = { ...fresh.details, [key]: next }
    for (const v of values) if (v.sku) details[v.sku] = next
    await setLocal(KEYS.redeemCatalog, { ...fresh, details })
    await setLastRedeemLog(partial ? `Read ${pricedCount(values)} of ${Math.max(read?.expected ?? 0, values.length + 1)} value(s) for ${next.title || 'the item'} — refresh the values to try again.` : `Read ${values.length} value(s) for ${next.title || 'the item'}.`, !partial)
    return next
  })
  if (detail?.partial) return { ok: true, detail, error: 'Some values did not load. Press Refresh values to try again.' }
  return detail ? { ok: true, detail } : cached ? { ok: true, detail: cached, cached: true, error: 'Refresh failed — showing the last read.' } : { ok: false, error: 'The item page could not be read.' }
}

// ---------- the Redeem press ----------

// Opens the item in the FOREGROUND and presses ONLY an enabled "Redeem now"
// (generalizing redeemOverwatchCoins in redeem.ts to any item/value). The
// caller has already shown the extension's own confirm. Nothing is closed:
// the tab is the user's from here, and Bing's final confirm and any
// address/e-mail steps are theirs.
export async function redeemItem(href: string, label: string, title: string, pts: number | null): Promise<void> {
  const url = itemUrl(href)
  if (!url) { await setLastRedeemLog('The redeem press did not run — no page to open.', false); return }
  const tab = await openUserTab(url)
  try {
    await waitForTabComplete(tab.id!, 15000)
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id! }, func: pressRedeemNow, args: [label || '', pts ?? 0, HYDRATION_MS],
    })
    const result = (injection && injection.result) as { clicked?: boolean; reason?: string } | null
    if (result && result.clicked) {
      await setLastRedeemLog(`"${title}": Redeem now was pressed — Bing's own confirm is next, on the page.`, true)
      return
    }
    const reason = (result && result.reason) || 'no result from the page'
    await setLastRedeemLog(`${redeemRefusalDetail(title, reason)} The page stayed open.`, false)
  } catch (e) {
    await setLastRedeemLog(`The redeem press failed early: ${e instanceof Error ? e.message : String(e)}. The page stayed open.`, false)
  }
}

// ---------- Set as goal ----------

// Writes the extension goal and, when asked (the UI only asks when
// syncBingGoal is on, after its confirm), presses Bing's own goal button once
// — skipped when Bing's last-read goal already matches. Records the goal
// signatures so the next stats read treats this as the newest change.
export async function setRedeemGoal(goal: { title: string; label: string; pts: number; href: string; pushBing: boolean }): Promise<{ ok: boolean; pushed: boolean; note: string }> {
  const patch = goalPatch(goal)
  await saveSettings(patch)
  const bing = await getLocal<{ title: string }>(KEYS.lastBingGoal)
  const sync = await getLocal<{ extSig: string; bingSig: string }>(KEYS.goalSync)
  await setLocal(KEYS.goalSync, { extSig: goalSig(patch.goalRedeemTitle, patch.goalRedeemLabel), bingSig: sync?.bingSig || '' })
  if (!goal.pushBing) return { ok: true, pushed: false, note: 'Goal set in the extension.' }
  const settings = await getSettings()
  if (!settings.syncBingGoal) return { ok: true, pushed: false, note: 'Goal set in the extension (Bing sync is off).' }
  if (bing && goalMatches({ title: patch.goalRedeemTitle, label: patch.goalRedeemLabel }, bing.title)) {
    return { ok: true, pushed: false, note: 'Bing already has this goal.' }
  }
  const url = itemUrl(goal.href)
  if (!url) return { ok: true, pushed: false, note: 'Goal set in the extension; no page to press Bing’s goal button on.' }
  // Goal sync is automation: background tab, never a foreground one.
  const tab = await createNormalTab(url)
  try {
    await waitForTabComplete(tab.id!, 15000)
    const [injection] = await chrome.scripting.executeScript({
      target: { tabId: tab.id! }, func: pressBingGoalButton, args: [goal.label || '', HYDRATION_MS],
    })
    const result = (injection && injection.result) as { clicked?: boolean; reason?: string } | null
    const pushed = !!(result && result.clicked)
    await setLastRedeemLog(pushed ? `Goal "${goal.title}" set; Bing's goal button was pressed — confirm on the page if it asks.` : `Goal set in the extension; Bing's button was not pressed (${(result && result.reason) || 'no answer'}).`, pushed)
    return { ok: true, pushed, note: pushed ? 'Bing’s goal button pressed.' : `Bing’s button was not pressed (${(result && result.reason) || 'no answer'}).` }
  } catch (e) {
    return { ok: true, pushed: false, note: `Goal set in the extension; Bing push failed: ${e instanceof Error ? e.message : String(e)}` }
  }
}

