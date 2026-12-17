// Settings: one schema, one set of defaults, one normalizer. Every surface
// (worker, popup, dashboard) reads settings through `normalizeSettings`, so a
// malformed or older stored value can never reach the routine.

export const STEP_IDS = ['stats', 'claim', 'dailySet', 'keepEarning', 'imageSearch', 'search'] as const
export type StepId = (typeof STEP_IDS)[number]

export const STEP_LABEL: Record<StepId, string> = {
  stats: 'Read stats',
  claim: 'Claim points',
  dailySet: 'Daily set',
  keepEarning: 'Keep earning',
  imageSearch: 'Image search',
  search: 'Web searches',
}

export const QUERY_SOURCE_IDS = ['bingSuggest', 'wikipedia', 'trends', 'facts', 'local'] as const
export type QuerySourceId = (typeof QUERY_SOURCE_IDS)[number]

export const QUERY_SOURCE_LABEL: Record<QuerySourceId, string> = {
  bingSuggest: 'Bing suggestions',
  wikipedia: 'Wikipedia random article',
  trends: 'Google Trends',
  facts: 'Random facts',
  local: 'Built-in topics',
}

// Sources outside bing.com need an optional host permission, asked for only
// when the user turns the source on. Nothing is requested at install.
export const QUERY_SOURCE_ORIGINS: Partial<Record<QuerySourceId, string>> = {
  wikipedia: 'https://en.wikipedia.org/*',
  trends: 'https://trends.google.com/*',
  facts: 'https://uselessfacts.jsph.pl/*',
}

export type Appearance = 'system' | 'light' | 'dark'
export type SearchMode = 'auto' | 'fixed'
export type WorkWindow = 'separate' | 'current'

export interface Settings {
  steps: Record<StepId, boolean>
  stepOrder: StepId[]

  searchMode: SearchMode // auto: only what the day still needs; fixed: exactly searchCount
  searchCount: number // fixed-mode count, and auto-mode fallback when progress is unreadable
  minDelaySec: number
  maxDelaySec: number
  querySources: QuerySourceId[] // enabled sources, in preference order
  dailySetMax: number
  keepEarningMax: number // 0 = all open tiles

  runOnStartup: boolean
  oncePerDay: boolean
  confirmStartup: boolean
  confirmDelaySec: number

  scheduleEnabled: boolean
  scheduleTime: string // "HH:MM"
  nudgeEnabled: boolean
  nudgeTime: string
  prowlEnabled: boolean
  prowlMinMin: number
  prowlMaxMin: number
  quietHoursEnabled: boolean // no background search rounds between quietStart and quietEnd
  quietStart: string // "HH:MM"
  quietEnd: string // "HH:MM"; may be earlier than quietStart (the window crosses midnight)

  workWindow: WorkWindow
  goalPoints: number
  appearance: Appearance
  accent: string
}

export const DEFAULT_SETTINGS: Settings = {
  steps: { stats: true, claim: true, dailySet: true, keepEarning: true, imageSearch: true, search: true },
  stepOrder: ['stats', 'claim', 'dailySet', 'keepEarning', 'imageSearch', 'search'],

  searchMode: 'auto',
  searchCount: 30,
  minDelaySec: 5,
  maxDelaySec: 15,
  querySources: ['bingSuggest', 'local'],
  dailySetMax: 3,
  keepEarningMax: 0,

  runOnStartup: true,
  oncePerDay: true,
  confirmStartup: true,
  confirmDelaySec: 30,

  scheduleEnabled: false,
  scheduleTime: '09:00',
  nudgeEnabled: false,
  nudgeTime: '20:00',
  prowlEnabled: false,
  prowlMinMin: 15,
  prowlMaxMin: 45,
  quietHoursEnabled: true,
  quietStart: '23:00',
  quietEnd: '07:00',

  workWindow: 'separate',
  goalPoints: 0,
  appearance: 'system',
  accent: '#f2a20c',
}

const clampInt = (value: unknown, min: number, max: number, fallback: number): number => {
  const n = Math.round(Number(value))
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}
const bool = (value: unknown, fallback: boolean): boolean => (typeof value === 'boolean' ? value : fallback)
const oneOf = <T extends string>(value: unknown, options: readonly T[], fallback: T): T =>
  options.includes(value as T) ? (value as T) : fallback
const time = (value: unknown, fallback: string): string =>
  typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value) ? value : fallback

// Keeps a stored ordering's known ids, drops unknown and duplicate ones, and
// appends anything new so a future step can never be silently missing.
export function normalizeOrder<T extends string>(value: unknown, all: readonly T[], appendMissing = true): T[] {
  const seen = new Set<T>()
  if (Array.isArray(value)) {
    for (const id of value) if (all.includes(id as T)) seen.add(id as T)
  }
  if (appendMissing) for (const id of all) seen.add(id)
  return [...seen]
}

export function normalizeSettings(raw: unknown): Settings {
  const d = DEFAULT_SETTINGS
  const s = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>
  const stepsRaw = (s.steps && typeof s.steps === 'object' ? s.steps : {}) as Record<string, unknown>
  const steps = {} as Record<StepId, boolean>
  for (const id of STEP_IDS) steps[id] = bool(stepsRaw[id], d.steps[id])

  const minDelaySec = clampInt(s.minDelaySec, 2, 300, d.minDelaySec)
  const maxDelaySec = Math.max(minDelaySec, clampInt(s.maxDelaySec, 2, 600, d.maxDelaySec))
  const prowlMinMin = clampInt(s.prowlMinMin, 5, 240, d.prowlMinMin)
  const prowlMaxMin = Math.max(prowlMinMin, clampInt(s.prowlMaxMin, 5, 480, d.prowlMaxMin))
  const sources = Array.isArray(s.querySources)
    ? normalizeOrder(s.querySources, QUERY_SOURCE_IDS, false)
    : [...d.querySources]

  return {
    steps,
    stepOrder: normalizeOrder(s.stepOrder, STEP_IDS),
    searchMode: oneOf(s.searchMode, ['auto', 'fixed'] as const, d.searchMode),
    searchCount: clampInt(s.searchCount, 1, 60, d.searchCount),
    minDelaySec,
    maxDelaySec,
    querySources: sources,
    dailySetMax: clampInt(s.dailySetMax, 0, 10, d.dailySetMax),
    keepEarningMax: clampInt(s.keepEarningMax, 0, 20, d.keepEarningMax),
    runOnStartup: bool(s.runOnStartup, d.runOnStartup),
    oncePerDay: bool(s.oncePerDay, d.oncePerDay),
    confirmStartup: bool(s.confirmStartup, d.confirmStartup),
    confirmDelaySec: clampInt(s.confirmDelaySec, 30, 300, d.confirmDelaySec),
    scheduleEnabled: bool(s.scheduleEnabled, d.scheduleEnabled),
    scheduleTime: time(s.scheduleTime, d.scheduleTime),
    nudgeEnabled: bool(s.nudgeEnabled, d.nudgeEnabled),
    nudgeTime: time(s.nudgeTime, d.nudgeTime),
    prowlEnabled: bool(s.prowlEnabled, d.prowlEnabled),
    prowlMinMin,
    prowlMaxMin,
    quietHoursEnabled: bool(s.quietHoursEnabled, d.quietHoursEnabled),
    quietStart: time(s.quietStart, d.quietStart),
    quietEnd: time(s.quietEnd, d.quietEnd),
    workWindow: oneOf(s.workWindow, ['separate', 'current'] as const, d.workWindow),
    goalPoints: clampInt(s.goalPoints, 0, 10_000_000, d.goalPoints),
    appearance: oneOf(s.appearance, ['system', 'light', 'dark'] as const, d.appearance),
    accent: typeof s.accent === 'string' && /^#[0-9a-f]{6}$/i.test(s.accent) ? s.accent : d.accent,
  }
}

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.sync.get('settings')
  return normalizeSettings(settings)
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const current = await getSettings()
  const next = normalizeSettings({ ...current, ...patch })
  await chrome.storage.sync.set({ settings: next })
  return next
}
