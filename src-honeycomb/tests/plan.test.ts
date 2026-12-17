import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DEFAULT_SETTINGS, normalizeSettings } from '../src/shared/settings.ts'
import { buildPlan, recoverySteps, routineQueue } from '../src/core/plan.ts'
import { stats } from './fixtures.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('the plan marks run, skip and off', () => {
  const settings = normalizeSettings({ steps: { ...DEFAULT_SETTINGS.steps, imageSearch: false } })
  const plan = buildPlan(settings, stats(), NOW)
  const by = Object.fromEntries(plan.map((p) => [p.step, p]))
  assert.equal(by.stats.action, 'run')
  assert.equal(by.claim.action, 'skip')
  assert.equal(by.dailySet.action, 'skip')
  assert.equal(by.imageSearch.action, 'off')
  assert.equal(by.search.note, '7 searches needed')
})

test('fixed mode plans the configured count; unknown progress says so', () => {
  assert.equal(buildPlan(normalizeSettings({ searchMode: 'fixed', searchCount: 12 }), stats(), NOW).find((p) => p.step === 'search')!.note, '12 searches')
  assert.match(buildPlan(DEFAULT_SETTINGS, null, NOW).find((p) => p.step === 'search')!.note, /unknown/)
})

test('stats always runs first when enabled', () => {
  const q = routineQueue(normalizeSettings({ stepOrder: ['search', 'claim', 'stats'] }))
  assert.equal(q[0], 'stats')
  assert.ok(!routineQueue(normalizeSettings({ steps: { ...DEFAULT_SETTINGS.steps, stats: false } })).includes('stats'))
})

test('recovery retries provably open steps, and stops without progress', () => {
  const s = stats({ searchPoints: '45/60', readyToClaim: '30' })
  const first = recoverySteps(DEFAULT_SETTINGS, s, 0, null, NOW)
  assert.deepEqual(first.sort(), ['claim', 'imageSearch', 'search'].sort())
  assert.deepEqual(recoverySteps(DEFAULT_SETTINGS, s, 1, first.length, NOW), [])
  assert.deepEqual(recoverySteps(DEFAULT_SETTINGS, s, 2, null, NOW), [])
  // Unknown values are not evidence.
  assert.deepEqual(recoverySteps(DEFAULT_SETTINGS, stats({ searchPoints: null, readyToClaim: null,
    activities: { bingSearch: null, dailySet: null, bingApp: null, visualSearch: null } }), 0, null, NOW), [])
})
