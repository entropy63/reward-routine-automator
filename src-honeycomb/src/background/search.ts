// The web-search step: automatic (only what today still needs, verified by a
// fresh read after each batch) or a fixed count. Progress lives on the job,
// so a worker restart resumes mid-batch.

import type { Stats, StepStatus } from '../shared/storage.ts'
import { judgeSettlement, progressPair } from '../core/verdicts.ts'
import { randomDelayMs } from '../core/schedule.ts'
import { bingSearchUrl } from '../core/queries.ts'
import { typeSearch } from '../page/bing-actions.ts'
import { friendlyError, inject, StepError } from './inject.ts'
import { readStats } from './stats.ts'
import { existingWorkTab, sleep, tabUrl, waitForLoad, workTab } from './workspace.ts'
import { nextQuery, prefetchQuery, rememberSubmitted } from './queries.ts'
import { checkpoint, pause, Stopped, type StepContext, type StepOutcome } from './context.ts'

const MAX_CONSECUTIVE_FAILURES = 5

export async function searchStep(ctx: StepContext): Promise<StepOutcome> {
  const { job, settings } = ctx
  const auto = settings.searchMode === 'auto' && job.searchCountOverride == null
  if (!job.search) {
    let count = job.searchCountOverride ?? settings.searchCount
    let startPair: [number, number] | null = null
    if (auto) {
      await ctx.status('Checking how many searches today still needs')
      const stats = await readStats('search', settings.workWindow)
      checkpoint(ctx)
      startPair = progressPair(stats?.searchPoints)
      if (startPair) {
        if (startPair[0] >= startPair[1]) return { status: 'skipped', note: `already ${startPair[0]}/${startPair[1]}` }
        count = Math.ceil((startPair[1] - startPair[0]) / 3)
      }
    }
    job.search = { remaining: count, round: 1, startPair, submitted: 0, failures: 0 }
    await ctx.save()
  }
  const progress = job.search
  addressSearches = 0
  prefetchQuery(settings.querySources)

  for (;;) {
    while (progress.remaining > 0) {
      checkpoint(ctx)
      await ctx.status(`Searching: ${progress.submitted + 1} of ${progress.submitted + progress.remaining}`)
      let ok = false
      let reason = ''
      try {
        ok = await oneSearch(ctx)
      } catch (e) {
        if (e instanceof Stopped) throw e
        reason = friendlyError(e)
      }
      checkpoint(ctx)
      if (ok) {
        progress.remaining--
        progress.submitted++
        progress.failures = 0
        await ctx.save()
        prefetchQuery(settings.querySources)
        if (progress.remaining > 0) {
          const delay = randomDelayMs(settings.minDelaySec, settings.maxDelaySec)
          await ctx.status(`Searched ${progress.submitted}; next in ${Math.round(delay / 1000)}s`)
          await pause(ctx, delay)
        }
      } else {
        progress.failures++
        await ctx.save()
        console.warn('search attempt failed:', reason)
        if (progress.failures >= MAX_CONSECUTIVE_FAILURES) {
          return { status: 'failed', note: `${progress.submitted} searches, then ${progress.failures} failures in a row (${reason || 'no results page'})` }
        }
        await pause(ctx, 4000)
      }
    }
    if (!auto) return { status: 'done', note: `${progress.submitted} searches${viaNote()}` }

    // Verify: did the points move? Run only what is still missing.
    await ctx.status('Checking the search points')
    await pause(ctx, 8000)
    const stats: Stats | null = await readStats('search', settings.workWindow)
    checkpoint(ctx)
    const nowPair = progressPair(stats?.searchPoints)
    const verdict = judgeSettlement(progress.round, progress.startPair, nowPair)
    if (verdict.verdict === 'continue') {
      progress.round++
      progress.startPair = nowPair
      progress.remaining = verdict.more
      await ctx.save()
      continue
    }
    const status: StepStatus = verdict.reason === 'notCounting' ? 'failed' : 'done'
    return { status, note: `${progress.submitted} searches${viaNote()}, ${verdict.note}` }
  }
}

// Searches this worker sent through the results URL instead of the box,
// reported in the step's note so a changed Bing layout shows up in the log.
let addressSearches = 0
const viaNote = (): string => (addressSearches ? ` (${addressSearches} via the address bar)` : '')

async function oneSearch(ctx: StepContext): Promise<boolean> {
  let tabId = await existingWorkTab(['bing.com'])
  const url = tabId != null ? await tabUrl(tabId) : null
  if (tabId == null || !url || url.hostname === 'rewards.bing.com') {
    tabId = await workTab('https://www.bing.com/', ctx.settings.workWindow)
  }
  if (!(await waitForLoad(tabId))) throw new StepError('Bing did not finish loading')
  checkpoint(ctx)
  const picked = await nextQuery(ctx.settings.querySources)
  checkpoint(ctx)
  const query = picked.query
  const typed = await inject(tabId, typeSearch, [query, Date.now() + 60000], 70000).catch(() => null)
  checkpoint(ctx)
  let via = 'typed'
  if (!typed?.ok) {
    // Bing sometimes hides its box (a consent banner, a new layout, a page
    // that never hydrated). Loading the results URL is the same search, the
    // way the address bar would send it.
    via = 'address'
    await chrome.tabs.update(tabId, { url: bingSearchUrl(query), active: true })
  }
  // Confirm the submission by its results page.
  const want = query.trim().toLowerCase()
  const until = Date.now() + 12000
  while (Date.now() < until) {
    checkpoint(ctx)
    const now = await tabUrl(tabId)
    if (now && now.hostname.endsWith('bing.com') && now.pathname === '/search' &&
        (now.searchParams.get('q') || '').trim().toLowerCase() === want) {
      await rememberSubmitted(query)
      await waitForLoad(tabId, 20000)
      if (via === 'address') addressSearches++
      return true
    }
    await sleep(250)
  }
  // A failed submission leaves the box dirty; start the next try clean.
  await chrome.tabs.update(tabId, { url: 'https://www.bing.com/' }).catch(() => {})
  throw new StepError('no results page after submitting')
}
