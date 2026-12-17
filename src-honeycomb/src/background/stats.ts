// Reading the account: the dashboard and the Earn page, merged. A "search"
// read only wants the search-points pair and stops at the first page that
// answers it.

import type { RawStats, Stats, HistoryPoint } from '../shared/storage.ts'
import { KEYS, getLocal, setLocal } from '../shared/storage.ts'
import type { WorkWindow } from '../shared/settings.ts'
import { mergeStats, overlayStats, parsePoints, localDayKey } from '../core/verdicts.ts'
import { recordBalance } from '../core/history.ts'
import { readRewardsStats } from '../page/read-stats.ts'
import { inject } from './inject.ts'
import { waitForLoad, workTab } from './workspace.ts'

export const REWARDS_DASHBOARD = 'https://rewards.bing.com/dashboard'
export const REWARDS_EARN = 'https://rewards.bing.com/earn'
const READ_MS = 20000

async function readPage(url: string, mode: 'cards' | 'streaks' | 'search', windowMode: WorkWindow): Promise<RawStats | null> {
  const tabId = await workTab(url, windowMode)
  await waitForLoad(tabId, 30000)
  try {
    return (await inject(tabId, readRewardsStats, [READ_MS, mode], READ_MS + 10000)) as RawStats | null
  } catch (e) {
    console.warn(`stats read of ${url} failed`, e)
    return null
  }
}

export async function readStats(scope: 'full' | 'search', windowMode: WorkWindow): Promise<Stats | null> {
  let dashboard: RawStats | null
  let earn: RawStats | null = null
  if (scope === 'search') {
    dashboard = await readPage(REWARDS_DASHBOARD, 'search', windowMode)
    if (dashboard?.searchPoints == null) earn = await readPage(REWARDS_EARN, 'search', windowMode)
  } else {
    dashboard = await readPage(REWARDS_DASHBOARD, 'cards', windowMode)
    earn = await readPage(REWARDS_EARN, 'streaks', windowMode)
  }
  if (!dashboard && !earn) return null
  const now = Date.now()
  const merged = mergeStats(dashboard, earn, now)
  const previous = await getLocal<Stats | null>(KEYS.stats, null)
  const stats = overlayStats(previous, merged)
  await setLocal(KEYS.stats, stats)

  const balance = parsePoints(merged.availablePoints)
  if (balance != null) {
    const history = await getLocal<HistoryPoint[]>(KEYS.history, [])
    await setLocal(KEYS.history, recordBalance(history, localDayKey(new Date(now)), balance))
  }
  return stats
}

// Which values a read actually found, for the log line.
export function describeRead(stats: Stats | null): string {
  if (!stats) return 'nothing could be read (are you signed in to Bing?)'
  const parts: string[] = []
  if (stats.availablePoints) parts.push(`${stats.availablePoints} points`)
  if (stats.searchPoints) parts.push(`search ${stats.searchPoints}`)
  if (stats.activities.dailySet) parts.push(`daily set ${stats.activities.dailySet}`)
  if (stats.keepEarning) parts.push(`${stats.keepEarning.open} of ${stats.keepEarning.total} activities open`)
  return parts.length ? parts.join(', ') : 'the pages loaded but no values were found'
}
