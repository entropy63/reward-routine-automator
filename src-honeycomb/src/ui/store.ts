// The pages' view of chrome.storage: one read at open, then the onChanged
// events applied to an in-memory copy. Bursts of changes (a run writes the
// job, the log and the stats close together) are coalesced into one update
// per frame, and each page re-renders only the parts whose keys changed.

import type { Settings } from '../shared/settings.ts'
import { normalizeSettings } from '../shared/settings.ts'
import type { HistoryPoint, Job, LogEntry, ScheduleState, Stats } from '../shared/storage.ts'
import { KEYS } from '../shared/storage.ts'

export interface UiState {
  settings: Settings
  stats: Stats | null
  history: HistoryPoint[]
  log: LogEntry[]
  job: Job | null
  lastJob: Job | null
  schedule: Partial<ScheduleState> | null
}

export type StateKey = keyof UiState

const LOCAL_KEYS = {
  [KEYS.stats]: 'stats',
  [KEYS.history]: 'history',
  [KEYS.log]: 'log',
  [KEYS.job]: 'job',
  [KEYS.lastJob]: 'lastJob',
  [KEYS.schedule]: 'schedule',
} as const satisfies Record<string, Exclude<StateKey, 'settings'>>

const list = <T>(value: unknown): T[] => (Array.isArray(value) ? (value as T[]) : [])
const object = <T>(value: unknown): T | null => (value && typeof value === 'object' ? (value as T) : null)

function assign(state: UiState, key: Exclude<StateKey, 'settings'>, value: unknown): void {
  switch (key) {
    case 'history':
      state.history = list<HistoryPoint>(value)
      break
    case 'log':
      state.log = list<LogEntry>(value)
      break
    case 'stats':
      state.stats = object<Stats>(value)
      break
    case 'job':
      state.job = object<Job>(value)
      break
    case 'lastJob':
      state.lastJob = object<Job>(value)
      break
    case 'schedule':
      state.schedule = object<Partial<ScheduleState>>(value)
      break
  }
}

export async function loadState(): Promise<UiState> {
  const [local, sync] = await Promise.all([
    chrome.storage.local.get(Object.keys(LOCAL_KEYS)),
    chrome.storage.sync.get('settings'),
  ])
  const state: UiState = {
    settings: normalizeSettings(sync.settings),
    stats: null, history: [], log: [], job: null, lastJob: null, schedule: null,
  }
  for (const [storageKey, key] of Object.entries(LOCAL_KEYS)) assign(state, key, local[storageKey])
  return state
}

export function watchState(state: UiState, onChange: (changed: Set<StateKey>) => void): void {
  let pending = new Set<StateKey>()
  let scheduled = false
  const flush = () => {
    scheduled = false
    const changed = pending
    pending = new Set()
    if (changed.size) onChange(changed)
  }
  chrome.storage.onChanged.addListener((changes, area) => {
    for (const [storageKey, change] of Object.entries(changes)) {
      if (area === 'sync' && storageKey === 'settings') {
        state.settings = normalizeSettings(change.newValue)
        pending.add('settings')
      } else if (area === 'local' && storageKey in LOCAL_KEYS) {
        const key = LOCAL_KEYS[storageKey as keyof typeof LOCAL_KEYS]
        assign(state, key, change.newValue)
        pending.add(key)
      }
    }
    if (!pending.size || scheduled) return
    scheduled = true
    // A visible page updates on the next frame; a hidden tab (no frames) on a
    // throttled timer, so it is current when it comes back.
    if (document.visibilityState === 'visible') requestAnimationFrame(flush)
    else setTimeout(flush, 100)
  })
}

// A part of a page that re-renders when one of its keys changed.
export interface Part {
  keys: StateKey[]
  render: (state: UiState) => void
}

export function updateParts(parts: Part[], state: UiState, changed: Set<StateKey> | null): void {
  for (const part of parts) {
    if (!changed || part.keys.some((k) => changed.has(k))) part.render(state)
  }
}
