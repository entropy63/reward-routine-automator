// The routine steps. Each takes the run context and returns an outcome. The
// web-search step lives in search.ts; the rest are here.
//
// Every wait on a page is driven from the worker (pollPage): the page-side
// functions do one poll per call, so a hidden, throttled page keeps up.

import type { StepId } from '../shared/settings.ts'
import type { Stats } from '../shared/storage.ts'
import { KEYS, getLocal } from '../shared/storage.ts'
import { claimStep as claimPage, openTilesStep } from '../page/rewards-actions.ts'
import { attachImage, hasImageInput, openVisualSearch } from '../page/bing-actions.ts'
import { hiddenNote, inject, injectAllFrames, injectFrame, pollPage } from './inject.ts'
import { describeRead, lastReadReport, readStats, REWARDS_DASHBOARD, REWARDS_EARN } from './stats.ts'
import { closeSpawnedTabs, settleSpawnedTabs, spawnedCount, tabNavigatedSince, tabUrl, waitForLoad, workTab } from './workspace.ts'
import { randomImage } from './image.ts'
import { searchStep } from './search.ts'
import { checkpoint, pause, type StepContext, type StepOutcome } from './context.ts'

// The context types live in context.ts; re-exported for existing importers.
export { Stopped, type StepContext, type StepOutcome } from './context.ts'

export const STEPS: Record<StepId, (ctx: StepContext) => Promise<StepOutcome>> = {
  stats: statsStep,
  claim: claimStep,
  dailySet: (ctx) => tilesStep(ctx, 'dailySet'),
  keepEarning: (ctx) => tilesStep(ctx, 'keepEarning'),
  imageSearch: imageStep,
  search: searchStep,
}

let runs = 0
const runId = (what: string): string => `${what}-${Date.now().toString(36)}-${++runs}`

// Appended to a failure when the page was hidden while it worked.
function whyHidden(ctx: StepContext, hidden: boolean): string {
  return hidden ? ` (${hiddenNote(ctx.settings.workWindow)})` : ''
}

async function statsStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Reading your Rewards dashboard')
  const stats = await readStats('full', ctx.settings.workWindow)
  checkpoint(ctx)
  return { status: stats ? 'done' : 'failed', note: describeRead(stats, lastReadReport(), ctx.settings.workWindow) }
}

async function claimStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Claiming points')
  const tabId = await workTab(REWARDS_DASHBOARD, ctx.settings.workWindow)
  await waitForLoad(tabId)
  checkpoint(ctx)
  const got = await pollPage(tabId, claimPage, [runId('claim'), 30000], { deadlineMs: 40000, checkpoint: () => checkpoint(ctx) })
  const result = got.reply?.done ? got.reply.result : null
  switch (result?.outcome) {
    case 'claimed':
      return { status: 'done', note: result.points ? `claimed ${result.points} points` : 'claimed' }
    case 'nothing':
      return { status: 'done', note: 'nothing waiting to claim' }
    case 'unknown':
      return { status: 'done', note: `pressed Claim, no confirmation seen${whyHidden(ctx, got.hidden)}` }
    default:
      return { status: 'failed', note: `${result?.reason || 'the claim did not finish in time'}${whyHidden(ctx, got.hidden)}` }
  }
}

const SECTIONS = {
  dailySet: { names: ['daily set', 'daily sets'], urls: [REWARDS_DASHBOARD, REWARDS_EARN], skipSpent: false },
  keepEarning: { names: ['keep earning', 'more activities', 'more ways to earn'], urls: [REWARDS_EARN, REWARDS_DASHBOARD], skipSpent: true },
} as const

async function tilesStep(ctx: StepContext, id: 'dailySet' | 'keepEarning'): Promise<StepOutcome> {
  const section = SECTIONS[id]
  const max = id === 'dailySet' ? ctx.settings.dailySetMax : ctx.settings.keepEarningMax
  let hidden = false
  for (const url of section.urls) {
    await ctx.status(`Opening ${id === 'dailySet' ? 'daily set' : 'keep-earning'} activities`)
    const tabId = await workTab(url, ctx.settings.workWindow)
    await waitForLoad(tabId)
    checkpoint(ctx)
    const got = await pollPage(tabId, openTilesStep, [runId(id), [...section.names], max, section.skipSpent, 30000],
      { deadlineMs: 45000, checkpoint: () => checkpoint(ctx) })
    checkpoint(ctx)
    hidden ||= got.hidden
    const opened = got.reply?.done ? got.reply.opened : null
    if (opened === -1 || opened == null) continue // section not on this page, try the other
    if (opened === 0) return { status: 'done', note: 'nothing left to open' }
    // Let each opened activity load and register before the tabs close.
    await ctx.status(`Letting ${opened} ${opened === 1 ? 'activity' : 'activities'} register`)
    const lastClickAt = Date.now()
    const spawned = spawnedCount()
    await settleSpawnedTabs(lastClickAt, () => checkpoint(ctx))
    await closeSpawnedTabs()
    const blind = got.reply?.blind ? ', none looked unfinished' : ''
    return { status: 'done', note: `opened ${opened} (${spawned} tabs${blind})` }
  }
  return { status: 'failed', note: `the section was not found on the dashboard or the Earn page${whyHidden(ctx, hidden)}` }
}

// How long the image step may hunt for the dialog's file input, and how long
// a results page may take to start after the picture is handed over.
const IMAGE_ATTEMPTS = 24
const IMAGE_HUNT_MS = 60000
const RESULTS_START_MS = 6000

async function imageStep(ctx: StepContext): Promise<StepOutcome> {
  await ctx.status('Image search: opening Bing')
  const image = await randomImage()
  const tabId = await workTab('https://www.bing.com/', ctx.settings.workWindow)
  await waitForLoad(tabId)
  checkpoint(ctx)
  const opened = await inject(tabId, openVisualSearch, [], 10000)
  let hidden = opened?.hidden === true
  if (!opened?.ok) return { status: 'failed', note: `${opened?.detail || 'camera button not found'}${whyHidden(ctx, hidden)}` }
  await ctx.status('Image search: handing over the picture')
  const until = Date.now() + IMAGE_HUNT_MS
  for (let attempt = 1; attempt <= IMAGE_ATTEMPTS && Date.now() < until; attempt++) {
    await pause(ctx, 500)
    // Hold the unverifiable drop and paste routes back until the end.
    const allowDrop = attempt > IMAGE_ATTEMPTS - 4
    let frames: { frameId: number; result: boolean }[] = []
    try {
      frames = await injectAllFrames(tabId, hasImageInput, [], 8000)
    } catch {
      continue
    }
    const target = frames.find((f) => f.result) ?? (allowDrop ? frames[0] : undefined)
    if (!target) continue
    const before = (await tabUrl(tabId))?.href ?? ''
    const res = await injectFrame(tabId, target.frameId, attachImage, [image.base64, image.mimeType, allowDrop], 10000).catch(() => null)
    if (res?.ok) {
      await ctx.status('Image search: waiting for the results')
      const results = await awaitResults(ctx, tabId, before)
      return { status: 'done', note: `image sent via ${res.detail}${results}` }
    }
  }
  const probe = await inject(tabId, pageHidden, [], 5000).catch(() => null)
  hidden ||= probe === true
  return { status: 'failed', note: `the visual search dialog never offered a file input${whyHidden(ctx, hidden)}` }
}

// The visit registers when the results page loads: wait for the tab to start
// it (Bing navigates after the upload), let it load, then give it a moment.
async function awaitResults(ctx: StepContext, tabId: number, fromUrl: string): Promise<string> {
  const started = Date.now()
  while (Date.now() - started < RESULTS_START_MS) {
    checkpoint(ctx)
    if (await tabNavigatedSince(tabId, fromUrl)) {
      await waitForLoad(tabId, 20000)
      await pause(ctx, 3000)
      return ''
    }
    await pause(ctx, 250)
  }
  return ', no results page seen'
}

// document.visibilityState, for the failure note.
function pageHidden(): boolean {
  return document.visibilityState === 'hidden'
}

// Today's last read, for the skip verdicts.
export function lastStats(): Promise<Stats | null> {
  return getLocal<Stats | null>(KEYS.stats, null)
}
