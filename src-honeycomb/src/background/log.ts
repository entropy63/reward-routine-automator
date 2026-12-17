// The activity log: newest last, capped, written through one serialized queue
// so concurrent writers never drop each other's lines.

import type { LogEntry, LogLevel } from '../shared/storage.ts'
import { KEYS, getLocal, setLocal } from '../shared/storage.ts'

const MAX_ENTRIES = 400
let queue: Promise<void> = Promise.resolve()

export function log(level: LogLevel, text: string, step?: LogEntry['step']): Promise<void> {
  const entry: LogEntry = { at: Date.now(), level, text, ...(step ? { step } : {}) }
  console[level === 'error' ? 'error' : level === 'warn' ? 'warn' : 'log'](`[${step ?? 'honeycomb'}] ${text}`)
  queue = queue
    .then(async () => {
      const entries = await getLocal<LogEntry[]>(KEYS.log, [])
      entries.push(entry)
      await setLocal(KEYS.log, entries.slice(-MAX_ENTRIES))
    })
    .catch((e) => console.warn('log write failed', e))
  return queue
}

export async function clearLog(): Promise<void> {
  queue = queue.then(() => setLocal(KEYS.log, []))
  await queue
}
