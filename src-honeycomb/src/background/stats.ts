// Reading the account: the dashboard and the Earn page, merged. A "search"
// read only wants the search-points pair and stops at the first page that
// answers it.
//
// The page reader is a "one step" function the worker calls every 500 ms
// (pollPage), so a read keeps its pace when the routine window is covered
// and Chrome throttles the hidden page's own timers.

import type { RawStats, Stats, HistoryPoint } from '../shared/storage.ts'
import { KEYS, getLocal, setLocal } from '../shared/storage.ts'
import type { WorkWindow } from '../shared/settings.ts'
import { mergeStats, overlayStats, parsePoints, localDayKey } from '../core/verdicts.ts'
import { recordBalance } from '../core/history.ts'
import { readStatsStep } from '../page/read-stats.ts'
import { friendlyError, hiddenNote, pollPage } from './inject.ts'
import { waitForLoad, workTab } from './workspace.ts'
import { log } from './log.ts'

export const REWARDS_DASHBOARD = 'https://rewards.bing.com/dashboard'
export const REWARDS_EARN = 'https://rewards.bing.com/earn'
// The page's own read window (it answers done at the latest then), and the
// worker's backstop on top of it for slow calls.
const READ_MS = 20000
const READ_SLACK_MS = 5000

type Mode = 'cards' | 'streaks' | 'search'

export interface PageRead {
  page: 'dashboard' | 'Earn page'
  raw: RawStats | null
  complete: boolean // every value the mode waits for answered in time
  hidden: boolean // the page was hidden during the read
  presses: number // presses on the Today's points card
  flyoutOpened: boolean
  error: string | null
}

// What the last readStats() saw, for the step's note and the log.
export interface ReadReport {
  scope: 'full' | 'search'
  pages: PageRead[]
  hidden: boolean
}

let lastReport: ReadReport | null = null
export function lastReadReport(): ReadReport | null {
  return lastReport
}

let readCount = 0

async function readPage(url: string, mode: Mode, windowMode: WorkWindow): Promise<PageRead> {
  const page = url === REWARDS_EARN ? 'Earn page' : 'dashboard'
  const out: PageRead = { page, raw: null, complete: false, hidden: false, presses: 0, flyoutOpened: false, error: null }
  try {
    const tabId = await workTab(url, windowMode)
    await waitForLoad(tabId, 30000)
    const runId = `stats-${Date.now().toString(36)}-${++readCount}`
    const got = await pollPage(tabId, readStatsStep, [runId, READ_MS, mode], { deadlineMs: READ_MS + READ_SLACK_MS, everyMs: 500 })
    out.raw = got.reply?.stats ?? null
    out.complete = got.reply?.complete === true
    out.hidden = got.hidden
    out.presses = got.reply?.presses ?? 0
    out.flyoutOpened = got.reply?.flyoutOpened === true
  } catch (e) {
    console.warn(`stats read of ${url} failed`, e)
    out.error = friendlyError(e)
  }
  return out
}

// The search-points pair as Rewards shows it now: the dashboard, then the Earn
// page. Returns the raw read that carried a pair, or null when neither did.
// Unlike readStats it never falls back to today's last known pair, so a
// caller checking progress after a batch cannot mistake "not read" for
// "unchanged". The caller stores the result.
export async function readSearchPoints(windowMode: WorkWindow): Promise<RawStats | null> {
  for (const url of [REWARDS_DASHBOARD, REWARDS_EARN]) {
    const read = await readPage(url, 'search', windowMode)
    if (read.raw?.searchPoints != null) return read.raw
  }
  return null
}

export async function readStats(scope: 'full' | 'search', windowMode: WorkWindow): Promise<Stats | null> {
  const pages: PageRead[] = []
  if (scope === 'search') {
    pages.push(await readPage(REWARDS_DASHBOARD, 'search', windowMode))
    if (pages[0].raw?.searchPoints == null) pages.push(await readPage(REWARDS_EARN, 'search', windowMode))
  } else {
    pages.push(await readPage(REWARDS_DASHBOARD, 'cards', windowMode))
    pages.push(await readPage(REWARDS_EARN, 'streaks', windowMode))
  }
  const report: ReadReport = { scope, pages, hidden: pages.some((p) => p.hidden) }
  lastReport = report
  await reportTrouble(report, windowMode)

  const dashboard = pages.find((p) => p.page === 'dashboard')?.raw ?? null
  const earn = pages.find((p) => p.page === 'Earn page')?.raw ?? null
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

// A read that came back short while the page was hidden says why in the
// log, in words; so does a search-points read whose card never opened.
async function reportTrouble(report: ReadReport, windowMode: WorkWindow): Promise<void> {
  const step = report.scope === 'search' ? 'search' : 'stats'
  for (const p of report.pages) {
    if (!p.complete && p.hidden) {
      await log('warn', `Reading the ${p.page} came back incomplete: ${hiddenNote(windowMode)}.`, step)
    }
  }
  const pairFound = report.pages.some((p) => p.raw?.searchPoints != null)
  const pressed = report.pages.filter((p) => p.presses > 0)
  if (!pairFound && pressed.length && pressed.every((p) => !p.flyoutOpened)) {
    const presses = pressed.reduce((n, p) => n + p.presses, 0)
    await log('warn', `Search points not read: the Today's points card did not open (${presses} press${presses === 1 ? '' : 'es'}${report.hidden ? `; ${hiddenNote(windowMode)}` : ''}).`, step)
  }
}

// Which values a read actually found, for the log line.
export function describeRead(stats: Stats | null, report: ReadReport | null = null, windowMode: WorkWindow = 'separate'): string {
  if (!stats) {
    const error = report?.pages.find((p) => p.error)?.error
    if (report?.hidden) return `nothing could be read (${hiddenNote(windowMode)})`
    return error ? `nothing could be read (${error})` : 'nothing could be read (are you signed in to Bing?)'
  }
  const parts: string[] = []
  if (stats.availablePoints) parts.push(`${stats.availablePoints} points`)
  if (stats.searchPoints) parts.push(`search ${stats.searchPoints}`)
  if (stats.activities.dailySet) parts.push(`daily set ${stats.activities.dailySet}`)
  if (stats.keepEarning) parts.push(`${stats.keepEarning.open} of ${stats.keepEarning.total} activities open`)
  return parts.length ? parts.join(', ') : 'the pages loaded but no values were found'
}
