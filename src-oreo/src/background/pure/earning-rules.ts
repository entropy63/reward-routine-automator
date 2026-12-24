// What the Rewards program pays, and the small parsers/rules the goal estimate
// (pure/estimate.ts) is built on. Pure on purpose: no storage, no DOM — the page
// reader only hands over RAW TEXT and this file decides what it means, so the
// meaning is testable with fixture strings (the live-scan texts of 2026-12-21).
//
// Every read here is optional: a parser returns null on a miss and the estimate
// then falls back to a learned or guessed value, tagged so the UI can say so.

export type StreakKey = 'search' | 'dailySet' | 'edge' | 'bingApp' | 'visual'
export const STREAK_KEYS: StreakKey[] = ['search', 'dailySet', 'edge', 'bingApp', 'visual']
export const STREAK_LABEL: Record<StreakKey, string> = {
  search: 'Search streak', dailySet: 'Daily set streak', edge: 'Edge streak', bingApp: 'Bing app streak', visual: 'Visual search streak',
}
export type StreakMode = 'auto' | 'on' | 'off'

// Program constants. The two monthly bonuses are only DEFAULTS: the dashboard's
// "Your perks" shows the live amounts and the Settings let the user edit them.
export const DEFAULT_LEVEL_UP_PTS = 420
export const DEFAULT_SEARCH_BONUS_PTS = 210
export const STAMP_BONUS_PTS = 1000
export const STAMP_TARGET = 12
export const STREAK_LENGTH = 7
// Most streaks keep only a few weeks of reads; the estimate only looks 2 days back.
export const STREAK_HISTORY_DAYS = 21

// One streak card as the page showed it. `next` = reward for completing the
// next day; `final` = the day-7 reward. `guessed` = the card disagreed with
// itself or lacked the day-7 figure, so some number here is not a clean read.
export interface StreakCard { day: number; of: number; next: number; final: number; guessed: boolean }

// What the page reader returns per card: the card's own text and the progress
// bar's max (the day-7 reward on the live cards: 100, 100, 120, 50, 100).
export interface RawStreakCard { text: string | null; max?: number | null }

const num = (s: string): number => Number(s.replace(/,/g, ''))

// "Day 4 of 7 streak completed. Complete the next day to earn 3 points." (+ the
// card's "+5" chip and the bar max). Null unless BOTH the day line and the
// reward sentence are there — without them no forecast is honest. When the chip
// number and the sentence disagree (live: Bing app showed 5, sentence said 10)
// the SENTENCE wins and the card is tagged guessed.
export function parseStreakCard(raw: RawStreakCard | string | null | undefined): StreakCard | null {
  if (raw == null) return null
  const { text, max } = typeof raw === 'string' ? { text: raw, max: null } : raw
  if (!text) return null
  const dayM = /day\s+(\d+)\s+of\s+(\d+)/i.exec(text)
  const sentM = /earn\s+(\d[\d,]*)\s*(?:pts|points?)/i.exec(text)
  if (!dayM || !sentM) return null
  const next = num(sentM[1])
  let guessed = false
  const chipM = /\+\s*(\d[\d,]*)/.exec(text)
  if (chipM && num(chipM[1]) !== next) guessed = true
  let final = Number(max)
  if (!Number.isFinite(final) || final <= 0) { final = next; guessed = true }
  return { day: Number(dayM[1]), of: Number(dayM[2]) || STREAK_LENGTH, next, final, guessed }
}

// The perks block of the dashboard: "Monthly level up bonus 420 …",
// "Default search bonus 210 …". The first number after the label is the amount;
// "earned 420/420" and the Bing Star "Up to 2,100" never answer for these two.
export function parsePerk(text: string | null | undefined, kind: 'levelUp' | 'defaultSearch'): number | null {
  if (!text) return null
  const label = kind === 'levelUp' ? /level\s*up\s+bonus/i : /default\s+search\s+bonus/i
  const m = label.exec(text)
  if (!m) return null
  const after = /^\D{0,12}(\d[\d,]*)(?![\d,]|\s*\/)/.exec(text.slice(m.index + m[0].length))
  return after ? num(after[1]) : null
}

// The Daily set section: "N pts" per tile, summed. A total above 200 is not a
// daily set (it would be a page-wide match), so it is dropped.
export function parseDailySetPoints(text: string | null | undefined): number | null {
  if (!text) return null
  const all = Array.from(text.matchAll(/(\d[\d,]*)\s*(?:pts?|Pts?|PTS?)(?![a-z])/g)).map((m) => num(m[1]))
  if (!all.length) return null
  const sum = all.reduce((a, b) => a + b, 0)
  return sum > 0 && sum <= 200 ? sum : null
}

// Keep earning "10/30": points earned so far out of the section's total.
export function parseKeepEarningPoints(text: string | null | undefined): { earned: number; total: number } | null {
  const m = text ? /(\d+)\s*\/\s*(\d+)/.exec(text) : null
  if (!m) return null
  const earned = Number(m[1]), total = Number(m[2])
  return total > 0 && earned <= total ? { earned, total } : null
}

// ---------- dates ----------

export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number)
  const t = new Date(Date.UTC(y, m - 1, d + n))
  const pad = (v: number) => String(v).padStart(2, '0')
  return `${t.getUTCFullYear()}-${pad(t.getUTCMonth() + 1)}-${pad(t.getUTCDate())}`
}

// ---------- streak history ----------

// One row per local day: each streak's day number as read that day, plus the
// two source totals the estimate learns from (daily set pts, keep-earning pts).
export interface StreakDayRow {
  day: string
  d: Partial<Record<StreakKey, number>>
  dailySetPts?: number
  keepEarningPts?: number
}

export function recordStreakDay(
  history: StreakDayRow[] | null | undefined,
  day: string,
  cards: Partial<Record<StreakKey, StreakCard | null>>,
  extras: { dailySetPts?: number | null; keepEarningPts?: number | null } = {},
): StreakDayRow[] {
  const rows: StreakDayRow[] = (Array.isArray(history) ? history : [])
    .filter((r): r is StreakDayRow => !!r && typeof r.day === 'string' && !!r.d && typeof r.d === 'object')
    .map((r) => ({ ...r, d: { ...r.d } }))
  let row = rows.find((r) => r.day === day)
  if (!row) { row = { day, d: {} }; rows.push(row) }
  for (const key of STREAK_KEYS) {
    const card = cards[key]
    if (card) row.d[key] = card.day
  }
  const { dailySetPts, keepEarningPts } = extras
  if (typeof dailySetPts === 'number' && Number.isFinite(dailySetPts)) row.dailySetPts = Math.max(row.dailySetPts ?? 0, dailySetPts)
  if (typeof keepEarningPts === 'number' && Number.isFinite(keepEarningPts)) row.keepEarningPts = Math.max(row.keepEarningPts ?? 0, keepEarningPts)
  rows.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
  return rows.slice(-STREAK_HISTORY_DAYS)
}

// Does this streak count toward the forecast?
//  off  → never.   on → whenever its card exists.
//  auto → the card exists AND its day number changed between saved reads
//         inside the last 2 days (today counts, using the current card).
//         A restart (7 → 1) is movement too. Edge and Bing app are off by
//         default on the site, so auto keeps them out until they MOVE.
export function streakIsActive(
  key: StreakKey, mode: StreakMode, card: StreakCard | null,
  history: StreakDayRow[] | null | undefined, today: string,
): { active: boolean; reason: string } {
  const label = STREAK_LABEL[key]
  if (mode === 'off') return { active: false, reason: `${label} set to off` }
  if (!card) return { active: false, reason: `${label} not active: no card read` }
  if (mode === 'on') return { active: true, reason: 'forced on' }
  const since = addDays(today, -2)
  const seen: Array<{ day: string; n: number }> = []
  for (const r of Array.isArray(history) ? history : []) {
    if (r && r.day >= since && r.day < today && r.d && typeof r.d[key] === 'number') seen.push({ day: r.day, n: r.d[key] as number })
  }
  seen.sort((a, b) => (a.day < b.day ? -1 : 1))
  seen.push({ day: today, n: card.day })
  for (let i = 1; i < seen.length; i++) {
    if (seen[i].n !== seen[i - 1].n) return { active: true, reason: 'day advanced' }
  }
  return { active: false, reason: `${label} not active: day has not moved in 2 days` }
}

// The k-th forecast day (1 = the next completion): days N+1..6 pay `next`, day 7
// pays `final` and earns a stamp, then the streak restarts. Ali: the day-7
// reward is CONSTANT, so the same two numbers repeat every cycle.
export function streakReward(card: StreakCard, k: number): { pts: number; stamp: boolean } {
  const len = card.of > 0 ? card.of : STREAK_LENGTH
  const pos = ((card.day + k - 1) % len) + 1
  return pos === len ? { pts: card.final, stamp: true } : { pts: card.next, stamp: false }
}

// ---------- goal ----------

// The goal the bar and the estimate aim at: the saved Redeem card when the user
// picked one (goalMode 'redeem'), else the plain number. Label is '' for a number.
export function effectiveGoal(s: {
  goalMode: string; redeemGoalPts: number; goalRedeemPts: number; goalRedeemTitle: string; goalRedeemLabel: string
}): { target: number; label: string } {
  if (s.goalMode === 'redeem' && s.goalRedeemPts > 0) {
    return { target: s.goalRedeemPts, label: s.goalRedeemLabel || s.goalRedeemTitle || '' }
  }
  return { target: s.redeemGoalPts, label: '' }
}
