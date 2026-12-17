// The web-search step: automatic (only what today still needs, verified by a
// fresh read after each batch) or a fixed count. Progress lives on the job,
// so a worker restart resumes mid-batch.
//
// How a search goes out. The first search of each batch loads Bing's results
// URL, the closest an extension can come to an address-bar search (it also
// skips the heavy home page). Every following search is typed into that
// results page's own box. The worker paces the typing: each key is one small
// synchronous page call (page/search-keys.ts) and the waits between keys run
// on the worker's timers. The routine's window is usually covered by the
// user's own windows, and Chrome slows a hidden page's timers to once a
// second, and after a while to once a minute; typing driven from the page
// stalled there. When the box is missing or typing fails, the same query
// goes out through the results URL instead, and the step's note says so.
//
// A search counts once the tab commits its results page. The pause before
// the next one starts right away: the next typed search needs only the box,
// not the page's images and ads.

import type { SearchProgress, Stats, StepStatus } from '../shared/storage.ts'
import { KEYS, getLocal, setLocal } from '../shared/storage.ts'
import {
  MAX_SEARCH_ROUNDS, POINTS_PER_SEARCH, judgeSettlement, localDayKey, mergeStats, nextRate, overlayStats, progressPair,
  readRate, rememberedRate, searchesFor, type RateMemory,
} from '../core/verdicts.ts'
import { randomDelayMs } from '../core/schedule.ts'
import { bingSearchUrl, isResultsFor, queryKey, resultsQuery } from '../core/queries.ts'
import { typingPlan } from '../core/typing.ts'
import { prepareSearchBox, submitSearchBox, typeSearchKey, type BoxReply } from '../page/search-keys.ts'
import { readRewardsStats } from '../page/read-stats.ts'
import { friendlyError, inject, StepError, withTimeout } from './inject.ts'
import { readStats, REWARDS_DASHBOARD, REWARDS_EARN } from './stats.ts'
import { existingWorkTab, sleep, waitForLoad, workTab } from './workspace.ts'
import { nextQuery, prefetchQuery, rememberSubmitted } from './queries.ts'
import { checkpoint, Stopped, type StepContext, type StepOutcome } from './context.ts'

const MAX_CONSECUTIVE_FAILURES = 5
const SETTLE_MS = 8000 // Bing credits a search within seconds; the read waits this long
const LAG_RECHECK_MS = 20000 // one more look before calling a batch "not counting"
const PROWL_SETTLE_MS = 5000
const PREPARE_MS = 20000 // the first page call waits for the results page's DOM
const KEY_MS = 5000
const START_MS = 6000 // a pressed search starts its navigation within this
const COMMIT_MS = 20000 // and the results page commits within this
const ERROR_GRACE_MS = 6000 // time for Chrome to reload its own error page
const HEARTBEAT_MS = 30000
const READ_MS = 20000

type Via = 'url' | 'typed' | 'fallback'

export async function searchStep(ctx: StepContext): Promise<StepOutcome> {
  const { job, settings } = ctx
  const auto = settings.searchMode === 'auto' && job.searchCountOverride == null
  prefetchQuery(settings.querySources)
  if (!job.search) {
    const rate = rememberedRate(await getLocal<RateMemory | null>(KEYS.searchRate, null))
    let count = job.searchCountOverride ?? settings.searchCount
    let startPair: [number, number] | null = null
    if (auto) {
      await ctx.status('Checking how many searches today still needs')
      const stats = await readStats('search', settings.workWindow)
      checkpoint(ctx)
      startPair = progressPair(stats?.searchPoints)
      if (startPair) {
        if (startPair[0] >= startPair[1]) return { status: 'skipped', note: `already ${startPair[0]}/${startPair[1]}` }
        count = searchesFor(startPair, rate)
      }
    }
    job.search = {
      remaining: count, round: 1, startPair, submitted: 0, failures: 0,
      roundSubmitted: 0, pointsPerSearch: rate, via: { url: 0, typed: 0, fallback: 0 },
    }
    await ctx.save()
  }
  const progress = job.search
  progress.roundSubmitted ??= 0
  progress.pointsPerSearch ??= POINTS_PER_SEARCH
  progress.via ??= { url: 0, typed: 0, fallback: 0 }

  for (;;) {
    while (progress.remaining > 0) {
      checkpoint(ctx)
      await ctx.status(`Searching: ${progress.submitted + 1} of ${progress.submitted + progress.remaining}`)
      let via: Via | null = null
      let reason = ''
      try {
        via = await oneSearch(ctx, progress)
      } catch (e) {
        if (e instanceof Stopped) throw e
        reason = friendlyError(e)
      }
      checkpoint(ctx)
      if (via) {
        progress.remaining--
        progress.submitted++
        progress.roundSubmitted++
        progress.via[via]++
        progress.failures = 0
        await ctx.save()
        prefetchQuery(settings.querySources)
        if (progress.remaining > 0) {
          const delay = randomDelayMs(settings.minDelaySec, settings.maxDelaySec)
          await ctx.status(`Searched ${progress.submitted}; next in ${Math.round(delay / 1000)}s`)
          await rest(ctx, delay)
        }
      } else {
        progress.failures++
        await ctx.save()
        console.warn('search attempt failed:', reason)
        if (progress.failures >= MAX_CONSECUTIVE_FAILURES) {
          return {
            status: 'failed',
            note: `${progress.submitted} searches${viaNote(progress)}, then ${progress.failures} failures in a row (${reason || 'no results page'})`,
          }
        }
        await rest(ctx, 4000)
      }
    }
    if (!auto) {
      const note = `${progress.submitted} searches${viaNote(progress)}`
      return { status: 'done', note: job.trigger === 'prowl' ? note + (await prowlProgress(ctx)) : note }
    }

    // Verify: did the points move? Learn the rate from a batch that stayed
    // below the cap, then run only what is still missing.
    const nowPair = await settledPair(ctx, progress.startPair)
    const reading = readRate(progress.startPair, nowPair, progress.roundSubmitted)
    if (reading?.clean) {
      await setLocal(KEYS.searchRate, { day: localDayKey(), pointsPerSearch: reading.rate } satisfies RateMemory)
    }
    progress.pointsPerSearch = nextRate(progress.pointsPerSearch, reading)
    const verdict = judgeSettlement(progress.round, progress.startPair, nowPair, MAX_SEARCH_ROUNDS, progress.pointsPerSearch)
    if (verdict.verdict === 'continue') {
      progress.round++
      progress.startPair = nowPair
      progress.remaining = verdict.more
      progress.roundSubmitted = 0
      await ctx.save()
      continue
    }
    const status: StepStatus = verdict.reason === 'notCounting' ? 'failed' : 'done'
    return { status, note: `${progress.submitted} searches${viaNote(progress)}, ${verdict.note}${rateNote(progress)}` }
  }
}

// One search, start to receipt. Returns how it went out; throws when no
// results page opened.
async function oneSearch(ctx: StepContext, progress: SearchProgress): Promise<Via> {
  const { query } = await stoppable(ctx, nextQuery(ctx.settings.querySources))
  const boxTab = await typingTab(progress, query)
  if (boxTab == null) {
    // The first search of a batch, or the first after a failure.
    const tabId = await workTab(bingSearchUrl(query), ctx.settings.workWindow)
    if (!(await awaitResults(ctx, tabId, query, COMMIT_MS))) throw new StepError('the results page did not open')
    await rememberSubmitted(query)
    return 'url'
  }
  const trouble = (await typeInBox(ctx, boxTab, query)) ??
    ((await awaitResults(ctx, boxTab, query, START_MS)) ? null : 'pressing search did not open the results')
  if (!trouble) {
    await rememberSubmitted(query)
    return 'typed'
  }
  // Bing sometimes hides its box (a consent banner, a new layout, a page
  // that never hydrated). The results URL is the same search, the way the
  // address bar would send it.
  console.warn('typing the search failed, sending it by its URL:', trouble)
  progress.typingTrouble = trouble
  checkpoint(ctx)
  await chrome.tabs.update(boxTab, { url: bingSearchUrl(query) })
  if (!(await awaitResults(ctx, boxTab, query, COMMIT_MS))) throw new StepError('no results page after submitting')
  await rememberSubmitted(query)
  return 'fallback'
}

// The work tab, when the next search can be typed into its box: not the
// first search of the batch, the last attempt went through, and the tab shows
// a Bing results page (for another query) with no navigation under way.
async function typingTab(progress: SearchProgress, query: string): Promise<number | null> {
  if (!progress.roundSubmitted || progress.failures) return null
  const tabId = await existingWorkTab(['bing.com'])
  if (tabId == null) return null
  const tab = await chrome.tabs.get(tabId).catch(() => null)
  const shown = tab && !tab.pendingUrl ? resultsQuery(tab.url) : null
  return shown != null && queryKey(shown) !== queryKey(query) ? tabId : null
}

// Types `query` into the page's box at a person's pace and presses search.
// Returns why it could not, or null.
async function typeInBox(ctx: StepContext, tabId: number, query: string): Promise<string | null> {
  const token = crypto.randomUUID()
  const ready = await pageCall(ctx, tabId, prepareSearchBox, [token], PREPARE_MS)
  if (!ready.ok) return ready.reason || 'search box not found'
  const plan = typingPlan(query)
  await nap(ctx, plan.beforeFirst)
  for (let i = 0; i < query.length; i++) {
    const typed = await pageCall(ctx, tabId, typeSearchKey, [token, query[i]], KEY_MS)
    if (!typed.ok) return typed.reason || 'typing failed'
    if (i < plan.after.length) await nap(ctx, plan.after[i])
  }
  await nap(ctx, plan.beforeSubmit)
  const sent = await pageCall(ctx, tabId, submitSearchBox, [token, query], KEY_MS)
  return sent.ok ? null : sent.reason || 'the search button did not answer'
}

// One page call that answers { ok, reason }. Stop ends the wait at once; an
// injection that fails (a navigation, a closed tab) reads as a plain failure.
async function pageCall<A extends unknown[]>(
  ctx: StepContext,
  tabId: number,
  func: (...args: A) => BoxReply,
  args: A,
  timeoutMs: number,
): Promise<BoxReply> {
  try {
    return (await stoppable(ctx, inject(tabId, func, args, timeoutMs))) ?? { ok: false, reason: 'the page did not answer' }
  } catch (e) {
    if (e instanceof Stopped) throw e
    return { ok: false, reason: friendlyError(e) }
  }
}

// Waits for the tab to commit Bing's results page for `query`: the search's
// receipt. Also true when the navigation started but is slow to commit (the
// request went out). False when no navigation to it started within startMs.
// Throws when the results URL shows Chrome's error page and Chrome does not
// reload it by itself within a few seconds (it retries a visible error page
// after about a second).
async function awaitResults(ctx: StepContext, tabId: number, query: string, startMs: number): Promise<boolean> {
  const started = Date.now()
  let sent = false
  let errorSince = 0
  for (;;) {
    checkpoint(ctx)
    const tab = await chrome.tabs.get(tabId).catch(() => null)
    if (!tab) throw new StepError('the search tab was closed')
    if (isResultsFor(tab.pendingUrl, query)) {
      sent = true
    } else if (isResultsFor(tab.url, query)) {
      if (await resultsShown(tabId)) return true
      errorSince ||= Date.now()
      if (Date.now() - errorSince >= ERROR_GRACE_MS) throw new StepError('the page did not load (offline, or Bing is unreachable)')
      sent = true
    }
    const waited = Date.now() - started
    if (!errorSince && ((!sent && waited >= startMs) || waited >= COMMIT_MS)) return sent
    await nap(ctx, errorSince ? 500 : 100)
  }
}

// A committed results URL can still be Chrome's error page (offline, Bing
// unreachable). One immediate no-op injection tells them apart; anything else
// it runs into (a slow page, the next navigation) does not undo the receipt.
async function resultsShown(tabId: number): Promise<boolean> {
  try {
    await withTimeout(
      chrome.scripting.executeScript({ target: { tabId }, func: () => true, injectImmediately: true }),
      5000,
      'Results check',
    )
    return true
  } catch (e) {
    return !/error page/i.test(e instanceof Error ? e.message : String(e))
  }
}

// The verification read after a batch, a few seconds after its last search.
// When the pair has not moved, the dashboard may just be behind: one more
// look before the batch is judged "not counting".
async function settledPair(ctx: StepContext, startPair: [number, number] | null): Promise<[number, number] | null> {
  await ctx.status('Checking the search points')
  await rest(ctx, SETTLE_MS)
  const pair = await freshSearchPair(ctx)
  if (!pair || !startPair || pair[0] > startPair[0] || pair[0] >= pair[1]) return pair
  await ctx.status('The search points have not moved yet; checking again')
  await rest(ctx, LAG_RECHECK_MS)
  return (await freshSearchPair(ctx)) ?? pair
}

// The search pair as Rewards shows it now: the dashboard, then the Earn page.
// Null when neither shows one: readStats would hand back today's last known
// pair for a read that missed it, and after a batch an unread pair must not
// pass for an unchanged one. A fresh pair is stored like any read, so the
// popup and the scheduler's skip check see it.
async function freshSearchPair(ctx: StepContext): Promise<[number, number] | null> {
  for (const url of [REWARDS_DASHBOARD, REWARDS_EARN]) {
    checkpoint(ctx)
    const tabId = await workTab(url, ctx.settings.workWindow)
    await waitForLoad(tabId, 30000)
    checkpoint(ctx)
    const raw = await stoppable(ctx, inject(tabId, readRewardsStats, [READ_MS, 'search'], READ_MS + 10000)).catch((e) => {
      if (e instanceof Stopped) throw e
      console.warn(`search points read of ${url} failed`, e)
      return null
    })
    const pair = progressPair(raw?.searchPoints)
    if (raw && pair) {
      const previous = await getLocal<Stats | null>(KEYS.stats, null)
      await setLocal(KEYS.stats, overlayStats(previous, mergeStats(raw, null, Date.now())))
      return pair
    }
  }
  return null
}

// After a prowl round: one cheap read of the search pair, stored, so the
// scheduler's skip check sees the cap and stops prowling once it is reached.
async function prowlProgress(ctx: StepContext): Promise<string> {
  try {
    await ctx.status('Checking the search points')
    await rest(ctx, PROWL_SETTLE_MS)
    const pair = await freshSearchPair(ctx)
    return pair ? `, now ${pair[0]}/${pair[1]}` : ''
  } catch (e) {
    if (e instanceof Stopped) throw e
    console.warn('search points read after the prowl round failed', e)
    return ''
  }
}

// How the searches went out: "(12 typed, 3 via the address bar)". The first
// search of each batch uses the results URL by design; a typing failure that
// sent a search by its URL is reported after, with its reason.
export function viaNote(p: Pick<SearchProgress, 'via' | 'typingTrouble'>): string {
  const via = p.via ?? { url: 0, typed: 0, fallback: 0 }
  const address = via.url + via.fallback
  const parts = [via.typed ? `${via.typed} typed` : '', address ? `${address} via the address bar` : ''].filter(Boolean)
  let note = parts.length ? ` (${parts.join(', ')})` : ''
  if (via.fallback) {
    note += `, typing failed ${via.fallback === 1 ? 'once' : `${via.fallback} times`}${p.typingTrouble ? ` (${p.typingTrouble})` : ''}`
  }
  return note
}

function rateNote(p: SearchProgress): string {
  const rate = p.pointsPerSearch ?? POINTS_PER_SEARCH
  return rate === POINTS_PER_SEARCH ? '' : `, ${rate} ${rate === 1 ? 'point' : 'points'} a search`
}

// The pause between searches. The job's heartbeat is refreshed during a long
// one so it never looks like a stalled run.
async function rest(ctx: StepContext, ms: number): Promise<void> {
  const until = Date.now() + ms
  for (let left = ms; left > 0; left = until - Date.now()) {
    await nap(ctx, Math.min(left, HEARTBEAT_MS))
    if (until - Date.now() > 0) await ctx.save()
  }
  checkpoint(ctx)
}

// A wait on the worker's own timer that ends the moment Stop is pressed.
function nap(ctx: StepContext, ms: number): Promise<void> {
  return stoppable(ctx, sleep(Math.max(0, ms)))
}

// `work`, or Stopped the moment Stop is pressed.
function stoppable<T>(ctx: StepContext, work: Promise<T>): Promise<T> {
  checkpoint(ctx)
  return new Promise<T>((resolve, reject) => {
    const onStop = () => reject(new Stopped('stopped'))
    ctx.signal.addEventListener('abort', onStop, { once: true })
    work.then(resolve, reject).finally(() => ctx.signal.removeEventListener('abort', onStop))
  })
}
