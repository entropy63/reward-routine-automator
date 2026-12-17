// The routine steps. Each takes the run context and returns an outcome. The
// web-search step lives in search.ts; the rest are here.

import type { StepId } from '../shared/settings.ts'
import type { Stats } from '../shared/storage.ts'
import { KEYS, getLocal } from '../shared/storage.ts'
import { claimPoints, openSectionTiles } from '../page/rewards-actions.ts'
import { attachImage, hasImageInput, openVisualSearch } from '../page/bing-actions.ts'
import { inject, injectAllFrames, injectFrame } from './inject.ts'
import { describeRead, readStats, REWARDS_DASHBOARD, REWARDS_EARN } from './stats.ts'
import { closeSpawnedTabs, spawnedCount, waitForLoad, workTab } from './workspace.ts'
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

// Today's last read, for the skip verdicts.
export function lastStats(): Promise<Stats | null> {
  return getLocal<Stats | null>(KEYS.stats, null)
}
