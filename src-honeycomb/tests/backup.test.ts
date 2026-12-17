import { test } from 'node:test'
import assert from 'node:assert/strict'
import { makeBackup, readBackup, backupFileName } from '../src/core/backup.ts'
import { DEFAULT_SETTINGS } from '../src/shared/settings.ts'

test('a backup round-trips settings and history', () => {
  const settings = { ...DEFAULT_SETTINGS, searchMode: 'fixed' as const, searchCount: 12 }
  const history = [{ day: '2026-12-01', points: 100 }, { day: '2026-12-02', points: 160 }]
  const text = JSON.stringify(makeBackup(settings, history, '7.0.0', new Date('2026-12-17T10:00:00Z')))
  const back = readBackup(text)
  assert.deepEqual(back.settings, settings)
  assert.deepEqual(back.history, history)
  assert.equal(backupFileName(new Date('2026-12-17T10:00:00Z')), 'honeycomb-backup-2026-12-17.json')
})

test('foreign or broken files are refused with a readable reason', () => {
  assert.throws(() => readBackup('not json'), /not valid JSON/)
  assert.throws(() => readBackup('{"settings":{}}'), /not a Honeycomb backup/)
})

test('a hand-edited backup can only produce valid state', () => {
  const text = JSON.stringify({
    kind: 'reward-routine-automator/honeycomb-backup',
    settings: { searchCount: 9999, appearance: 'neon' },
    history: [{ day: 'yesterday', points: 5 }, { day: '2026-12-03', points: 'x' }, { day: '2026-12-04', points: 7 }],
  })
  const back = readBackup(text)
  assert.equal(back.settings.searchCount, 60)
  assert.equal(back.settings.appearance, DEFAULT_SETTINGS.appearance)
  assert.deepEqual(back.history, [{ day: '2026-12-04', points: 7 }])
})
