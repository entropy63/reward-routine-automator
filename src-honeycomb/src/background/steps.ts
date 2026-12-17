// The six routine steps. Each takes the run context and returns an outcome;
// none of them touches job bookkeeping beyond the search progress it owns.

import type { Settings, StepId } from '../shared/settings.ts'
import type { Job, Stats, StepStatus } from '../shared/storage.ts'
import { KEYS, getLocal } from '../shared/storage.ts'
import { judgeSettlement, progressPair } from '../core/verdicts.ts'
import { randomDelayMs } from '../core/schedule.ts'
import { claimPoints, openSectionTiles } from '../page/rewards-actions.ts'
import { attachImage, hasImageInput, openVisualSearch, typeSearch } from '../page/bing-actions.ts'
import { friendlyError, inject, injectAllFrames, injectFrame, StepError } from './inject.ts'
import { describeRead, readStats, REWARDS_DASHBOARD, REWARDS_EARN } from './stats.ts'
import { closeSpawnedTabs, existingWorkTab, sleep, spawnedCount, tabUrl, waitForLoad, workTab } from './workspace.ts'
import { nextQuery, prefetchQuery, rememberSubmitted } from './queries.ts'
import { bingSearchUrl } from '../core/queries.ts'
import { randomImage } from './image.ts'

export interface StepContext {
  job: Job
  settings: Settings
  signal: AbortSignal
  status(text: string): Promise<void>
  save(): Promise<void>
}

export interface StepOutcome {
  status: StepStatus
  note: string
}

export class Stopped extends Error {}

export function checkpoint(ctx: StepContext): void {
  if (ctx.signal.aborted) throw new Stopped('stopped')
}

// Sleep that wakes early on Stop.
async function pause(ctx: StepContext, ms: number): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    checkpoint(ctx)
    await sleep(Math.min(1000, until - Date.now()))
  }
  checkpoint(ctx)
}

export const STEPS: Record<StepId, (ctx: StepContext) => Promise<StepOutcome>> = {
  stats: statsStep,
  claim: claimStep,
  dailySet: (ctx) => tilesStep(ctx, 'dailySet'),
  keepEarning: (ctx) => tilesStep(ctx, 'keepEarning'),
  imageSearch: imageStep,
  search: searchStep,
}

async function statsStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Reading your Rewards dashboard')
  const stats = await readStats('full', ctx.settings.workWindow)
  checkpoint(ctx)
  return { status: stats ? 'done' : 'failed', note: describeRead(stats) }
}

async function claimStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Claiming points')
  const tabId = await workTab(REWARDS_DASHBOARD, ctx.settings.workWindow)
  await waitForLoad(tabId)
  checkpoint(ctx)
  const result = await inject(tabId, claimPoints, [30000], 40000)
  switch (result?.outcome) {
    case 'claimed':
      return { status: 'done', note: result.points ? `claimed ${result.points} points` : 'claimed' }
    case 'nothing':
      return { status: 'done', note: 'nothing waiting to claim' }
    case 'unknown':
      return { status: 'done', note: 'pressed Claim, no confirmation seen' }
    default:
      return { status: 'failed', note: result?.reason || 'claim script did not answer' }
  }
}

const SECTIONS = {
  dailySet: { names: ['daily set', 'daily sets'], urls: [REWARDS_DASHBOARD, REWARDS_EARN], skipSpent: false },
  keepEarning: { names: ['keep earning', 'more activities', 'more ways to earn'], urls: [REWARDS_EARN, REWARDS_DASHBOARD], skipSpent: true },
} as const

async function tilesStep(ctx: StepContext, id: 'dailySet' | 'keepEarning'): Promise<StepOutcome> {
  const section = SECTIONS[id]
  const max = id === 'dailySet' ? ctx.settings.dailySetMax : ctx.settings.keepEarningMax
  for (const url of section.urls) {
    await ctx.status(`Opening ${id === 'dailySet' ? 'daily set' : 'keep-earning'} activities`)
    const tabId = await workTab(url, ctx.settings.workWindow)
    await waitForLoad(tabId)
    checkpoint(ctx)
    const opened = await inject(tabId, openSectionTiles, [[...section.names], max, section.skipSpent, 30000], 40000)
    checkpoint(ctx)
    if (opened === -1 || opened == null) continue // section not on this page, try the other
    if (opened === 0) return { status: 'done', note: 'nothing left to open' }
    // Let each opened activity load and register before the tabs close.
    await ctx.status(`Letting ${opened} ${opened === 1 ? 'activity' : 'activities'} register`)
    await pause(ctx, 6000 + opened * 1500)
    const spawned = spawnedCount()
    await closeSpawnedTabs()
    return { status: 'done', note: `opened ${opened} (${spawned} tabs)` }
  }
  return { status: 'failed', note: 'the section was not found on the dashboard or the Earn page' }
}

async function imageStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Image search: opening Bing')
  const image = await randomImage()
  const tabId = await workTab('https://www.bing.com/', ctx.settings.workWindow)
  await waitForLoad(tabId)
  checkpoint(ctx)
  const opened = await inject(tabId, openVisualSearch, [], 10000)
  if (!opened?.ok) return { status: 'failed', note: opened?.detail || 'camera button not found' }
  await ctx.status('Image search: handing over the picture')
  for (let attempt = 1; attempt <= 24; attempt++) {
    await pause(ctx, 500)
    const allowDrop = attempt > 20
    let frames: { frameId: number; result: boolean }[] = []
    try {
      frames = await injectAllFrames(tabId, hasImageInput, [], 8000)
    } catch {
      continue
    }
    const target = frames.find((f) => f.result) ?? (allowDrop ? frames[0] : undefined)
    if (!target) continue
    const res = await injectFrame(tabId, target.frameId, attachImage, [image.base64, image.mimeType, allowDrop], 10000).catch(() => null)
    if (res?.ok) {
      await pause(ctx, 6000) // results load and the visit registers
      return { status: 'done', note: `image sent via ${res.detail}` }
    }
  }
  return { status: 'failed', note: 'the visual search dialog never offered a file input' }
}

// ---- web searches -------------------------------------------------------

const MAX_CONSECUTIVE_FAILURES = 5

async function searchStep(ctx: StepContext): Promise<StepOutcome> {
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

// Today's last read, for the skip verdicts.
export function lastStats(): Promise<Stats | null> {
  return getLocal<Stats | null>(KEYS.stats, null)
}
