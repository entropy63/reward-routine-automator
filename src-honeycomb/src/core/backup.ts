// Backup files: settings plus the points history, as plain JSON. Reading one
// back never trusts it: settings go through the normalizer and history
// entries are filtered to the expected shape, so a hand-edited or foreign
// file can only ever produce valid state.

import type { Settings } from '../shared/settings.ts'
import { normalizeSettings } from '../shared/settings.ts'
import type { HistoryPoint } from '../shared/storage.ts'
import { HISTORY_DAYS } from './history.ts'

export const BACKUP_KIND = 'reward-routine-automator/honeycomb-backup'

export interface Backup {
  kind: typeof BACKUP_KIND
  version: string
  savedAt: string
  settings: Settings
  history: HistoryPoint[]
}

export function makeBackup(settings: Settings, history: HistoryPoint[], version: string, now = new Date()): Backup {
  return { kind: BACKUP_KIND, version, savedAt: now.toISOString(), settings, history }
}

export function backupFileName(now = new Date()): string {
  const d = now.toISOString().slice(0, 10)
  return `honeycomb-backup-${d}.json`
}

// Throws with a readable message when the text is not a Honeycomb backup.
export function readBackup(text: string): { settings: Settings; history: HistoryPoint[] } {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('That file is not valid JSON.')
  }
  if (!data || typeof data !== 'object' || (data as { kind?: unknown }).kind !== BACKUP_KIND) {
    throw new Error('That file is not a Honeycomb backup.')
  }
  const raw = data as { settings?: unknown; history?: unknown }
  const history = (Array.isArray(raw.history) ? raw.history : [])
    .filter((p): p is HistoryPoint =>
      !!p && typeof p === 'object' && typeof (p as HistoryPoint).day === 'string' &&
      /^\d{4}-\d{2}-\d{2}$/.test((p as HistoryPoint).day) && Number.isFinite((p as HistoryPoint).points))
    .map((p) => ({ day: p.day, points: p.points }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0))
    .slice(-HISTORY_DAYS)
  return { settings: normalizeSettings(raw.settings), history }
}
