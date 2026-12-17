// The run engine under a small in-memory chrome: one runner per job however
// many wakes race, interrupted runs resumed or dropped with a reason, a crash
// or a hung step never leaves a run "in progress", and nothing opens routine
// tabs after a run has ended.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DROP_NOTE, MAX_JOB_AGE_MS, MAX_RESUMES, STUCK_AFTER_MS, isStuck, resumeVerdict } from '../src/core/jobs.ts'
import { dueWork } from '../src/core/schedule.ts'
import { normalizeSettings } from '../src/shared/settings.ts'
import { EMPTY_SCHEDULE } from '../src/shared/storage.ts'

test('resume verdicts', () => {
  const now = 1_000_000_000
  assert.equal(resumeVerdict(null, now, 's'), 'none')
  assert.equal(resumeVerdict({ heartbeatAt: now - 1000, session: 's' }, now, 's'), 'resume')
  assert.equal(resumeVerdict({ heartbeatAt: now - 1000, session: 'old' }, now, 's'), 'otherSession')
  // An unknown session (older jobs, storage failing) is never a reason to drop.
  assert.equal(resumeVerdict({ heartbeatAt: now - 1000 }, now, 's'), 'resume')
  assert.equal(resumeVerdict({ heartbeatAt: now - 1000, session: 's' }, now, null), 'resume')
  assert.equal(resumeVerdict({ heartbeatAt: now - MAX_JOB_AGE_MS - 1, session: 's' }, now, 's'), 'tooOld')
  // A clock set back makes the heartbeat look new: it resumes.
  assert.equal(resumeVerdict({ heartbeatAt: now + 3_600_000, session: 's' }, now, 's'), 'resume')
  assert.equal(resumeVerdict({ heartbeatAt: now, session: 's', resumes: MAX_RESUMES }, now, 's'), 'tooManyResumes')
  assert.equal(resumeVerdict({ heartbeatAt: now, session: 's', resumes: MAX_RESUMES - 1 }, now, 's'), 'resume')
})

test('stuck after ten quiet minutes', () => {
  assert.equal(isStuck(0, STUCK_AFTER_MS - 1), false)
  assert.equal(isStuck(0, STUCK_AFTER_MS), true)
})

test('the evening nudge waits for a running job', () => {
  const s = normalizeSettings({ nudgeEnabled: true, nudgeTime: '20:00' })
  const at = new Date(2026, 11, 17, 20, 30)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at, false).nudge, true)
  assert.equal(dueWork(s, EMPTY_SCHEDULE, at, true).nudge, false)
})

// ---- the engine with a fake browser ----

type Area = Map<string, unknown>
const areas: Record<'local' | 'sync' | 'session', Area> = { local: new Map(), sync: new Map(), session: new Map() }
let failNextRead: string | null = null
const calls = { windowsCreated: 0, windowsRemoved: [] as number[], tabsRemoved: [] as number[] }
const liveTabs = new Set<number>()
let nextId = 100

function storageArea(area: Area) {
  return {
    async get(keys?: string | string[] | null) {
      const list = keys == null ? [...area.keys()] : Array.isArray(keys) ? keys : [keys]
      if (failNextRead && list.includes(failNextRead)) {
        failNextRead = null
        throw new Error('storage read failed')
      }
      const out: Record<string, unknown> = {}
      for (const k of list) if (area.has(k)) out[k] = structuredClone(area.get(k))
      return out
    },
    async set(items: Record<string, unknown>) {
      for (const [k, v] of Object.entries(items)) area.set(k, structuredClone(v))
    },
    async remove(keys: string | string[]) {
      for (const k of Array.isArray(keys) ? keys : [keys]) area.delete(k)
    },
  }
}

const listeners = () => ({ addListener() {} })
;(globalThis as unknown as { chrome: unknown }).chrome = {
  storage: { local: storageArea(areas.local), sync: storageArea(areas.sync), session: storageArea(areas.session) },
  action: { setBadgeText: async () => {}, setBadgeBackgroundColor: async () => {} },
  runtime: { getPlatformInfo: async () => ({}), id: 'test' },
  notifications: { clear: (_id: string, cb?: () => void) => cb?.(), create: (_id: string, _o: unknown, cb?: () => void) => cb?.() },
  permissions: { contains: async () => true },
  windows: {
    async create() {
      calls.windowsCreated++
      const tabId = nextId++
      liveTabs.add(tabId)
      return { id: nextId++, tabs: [{ id: tabId }] }
    },
    async remove(id: number) {
      calls.windowsRemoved.push(id)
    },
    async getLastFocused() {
      return { id: 1 }
    },
    onRemoved: listeners(),
  },
  tabs: {
    async get(id: number) {
      if (!liveTabs.has(id)) throw new Error(`No tab with id: ${id}.`)
      return { id, status: 'complete', url: 'https://rewards.bing.com/' }
    },
    async update(id: number) {
      return { id }
    },
    async create() {
      const id = nextId++
      liveTabs.add(id)
      return { id }
    },
    async remove(ids: number | number[]) {
      for (const id of Array.isArray(ids) ? ids : [ids]) {
        calls.tabsRemoved.push(id)
        liveTabs.delete(id)
      }
    },
    onCreated: listeners(),
    onRemoved: listeners(),
    onReplaced: listeners(),
  },
}

const runner = await import('../src/background/runner.ts')
const { STEPS } = await import('../src/background/steps.ts')
const workspace = await import('../src/background/workspace.ts')
const { KEYS } = await import('../src/shared/storage.ts')
type Ctx = Parameters<(typeof STEPS)['stats']>[0]

// Every step done at once unless a test says otherwise; only Read stats and
// one more step are switched on.
const ran: string[] = []
function quickSteps(): void {
  for (const id of Object.keys(STEPS) as (keyof typeof STEPS)[]) {
    STEPS[id] = async () => {
      ran.push(id)
      return { status: 'done', note: 'ok' }
    }
  }
}
async function reset(): Promise<void> {
  await settle()
  for (const a of Object.values(areas)) a.clear()
  areas.sync.set('settings', {
    steps: { stats: false, claim: true, dailySet: false, keepEarning: false, imageSearch: false, search: false },
  })
  ran.length = 0
  calls.windowsCreated = 0
  calls.windowsRemoved.length = 0
  calls.tabsRemoved.length = 0
  failNextRead = null
  quickSteps()
}
const tick = () => new Promise((r) => setImmediate(r))
async function settle(limit = 2000): Promise<void> {
  for (let i = 0; i < limit && runner.isRunning(); i++) await tick()
  for (let i = 0; i < 20; i++) await tick()
}
const job = () => areas.local.get(KEYS.job) as Record<string, unknown> | null | undefined
const lastJob = () => areas.local.get(KEYS.lastJob) as Record<string, unknown> | undefined
const logText = () => ((areas.local.get(KEYS.log) as { text: string }[] | undefined) ?? []).map((e) => e.text).join('\n')

function orphan(extra: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'j1', trigger: 'manual', force: true, queue: ['claim'], current: null, search: null,
    searchCountOverride: null, recoveryRound: 0, results: [], startedAt: Date.now(), heartbeatAt: Date.now(),
    status: 'Claiming points', ...extra,
  }
}

test('two wakes at once resume an interrupted run once', async () => {
  await reset()
  areas.local.set(KEYS.job, orphan({ session: await runner.browserSession() }))
  await Promise.all([runner.resumeIfStale(), runner.resumeIfStale(), runner.resumeIfStale()])
  await settle()
  assert.deepEqual(ran, ['claim'])
  assert.equal(job() ?? null, null)
  assert.equal(lastJob()?.status, 'Finished')
  assert.equal((lastJob()?.resumes as number) ?? 0, 1)
})

test('two starts at once: one runs, the other is told it is busy', async () => {
  await reset()
  const results = await Promise.all([runner.startJob({ trigger: 'manual' }), runner.startJob({ trigger: 'manual' })])
  assert.deepEqual(results.sort(), ['busy', 'started'])
  await settle()
  assert.deepEqual(ran, ['claim'])
})

test('nothing switched on: the start says so', async () => {
  await reset()
  areas.sync.set('settings', { steps: { stats: false, claim: false, dailySet: false, keepEarning: false, imageSearch: false, search: false } })
  assert.equal(await runner.startJob({ trigger: 'manual' }), 'empty')
})

test('a run from before a browser restart is dropped, with its window', async () => {
  await reset()
  areas.session.set('workspace', { mode: 'separate', windowId: 7, tabId: 70, extraTabs: [], ownsWindow: true })
  liveTabs.add(70)
  await workspace.restoreWorkspace()
  areas.local.set(KEYS.job, orphan({ session: 'a-previous-session' }))
  await runner.resumeIfStale()
  assert.equal(job() ?? null, null)
  assert.equal(lastJob()?.status, 'Interrupted')
  assert.match(logText(), new RegExp(DROP_NOTE.otherSession.slice(0, 40)))
  assert.deepEqual(calls.windowsRemoved, [7])
  assert.deepEqual(ran, [])
  liveTabs.delete(70)
})

test('a run older than the limit is dropped; one that keeps dying too', async () => {
  await reset()
  const session = await runner.browserSession()
  areas.local.set(KEYS.job, orphan({ session, heartbeatAt: Date.now() - MAX_JOB_AGE_MS - 60_000 }))
  await runner.resumeIfStale()
  assert.equal(job() ?? null, null)
  assert.match(logText(), /too old to resume/)
  areas.local.set(KEYS.job, orphan({ session, resumes: MAX_RESUMES }))
  await runner.resumeIfStale()
  assert.equal(job() ?? null, null)
  assert.match(logText(), /kept being interrupted/)
  assert.deepEqual(ran, [])
})

test('no run, but a routine window left open: it is closed', async () => {
  await reset()
  areas.session.set('workspace', { mode: 'separate', windowId: 8, tabId: 80, extraTabs: [], ownsWindow: true })
  liveTabs.add(80)
  await workspace.restoreWorkspace()
  assert.equal(workspace.hasWorkspace(), true)
  await runner.resumeIfStale()
  assert.equal(workspace.hasWorkspace(), false)
  assert.deepEqual(calls.windowsRemoved, [8])
  liveTabs.delete(80)
})

test('a crash outside the steps ends the run instead of leaving it running', async () => {
  await reset()
  failNextRead = KEYS.stats // the skip rule reads the last stats before the step
  areas.sync.set('settings', { steps: { stats: false, claim: true, dailySet: false, keepEarning: false, imageSearch: false, search: false } })
  assert.equal(await runner.startJob({ trigger: 'schedule' }), 'started')
  await settle()
  assert.equal(runner.isRunning(), false)
  assert.equal(job() ?? null, null)
  assert.equal(lastJob()?.status, 'Crashed')
  assert.match(logText(), /ended on an error.*storage read failed/)
  // The next start is not blocked.
  assert.equal(await runner.startJob({ trigger: 'manual' }), 'started')
  await settle()
  assert.deepEqual(ran, ['claim'])
})

test('Stop ends a hung step at once; the step can no longer save or open tabs', async () => {
  await reset()
  let release!: () => void
  const hung = new Promise<void>((r) => (release = r))
  let lateSave: unknown = 'not reached'
  let lateTab: unknown = 'not reached'
  STEPS.claim = async (ctx: Ctx) => {
    await workspace.workTab('https://rewards.bing.com/', 'separate')
    await hung
    lateSave = await ctx.save().then(() => 'saved', (e: Error) => e.constructor.name)
    lateTab = await workspace.workTab('https://rewards.bing.com/', 'separate').then(() => 'opened', () => 'refused')
    return { status: 'done', note: 'late' }
  }
  assert.equal(await runner.startJob({ trigger: 'manual', steps: ['claim'], force: true }), 'started')
  for (let i = 0; i < 50 && calls.windowsCreated === 0; i++) await tick()
  assert.equal(calls.windowsCreated, 1)
  await runner.stopJob()
  await settle()
  assert.equal(runner.isRunning(), false)
  assert.equal(job() ?? null, null)
  assert.equal(lastJob()?.status, 'Stopped')
  assert.equal(calls.windowsRemoved.length, 1) // the routine window closed with the stop
  release()
  for (let i = 0; i < 50; i++) await tick()
  assert.equal(lateSave, 'Stopped')
  assert.equal(lateTab, 'refused')
  assert.equal(calls.windowsCreated, 1)
  assert.equal(job() ?? null, null)
})

test('the watchdog ends a run that shows no sign of life', async (t) => {
  await reset()
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() })
  STEPS.claim = () => new Promise(() => {}) // never answers
  assert.equal(await runner.startJob({ trigger: 'manual', steps: ['claim'], force: true }), 'started')
  for (let i = 0; i < 20; i++) await tick()
  t.mock.timers.tick(STUCK_AFTER_MS - 60_000)
  for (let i = 0; i < 20; i++) await tick()
  assert.equal(runner.isRunning(), true)
  t.mock.timers.tick(80_000)
  await settle()
  assert.equal(runner.isRunning(), false)
  assert.equal(job() ?? null, null)
  assert.equal(lastJob()?.status, 'Ended')
  assert.match(logText(), /no progress for 10 minutes/)
})

test('a step that keeps checking in is not stuck', async (t) => {
  await reset()
  t.mock.timers.enable({ apis: ['setInterval', 'Date'], now: Date.now() })
  let alive = true
  STEPS.claim = async (ctx: Ctx) => {
    while (alive) {
      ctx.alive?.()
      await tick()
    }
    return { status: 'done', note: 'slow but fine' }
  }
  await runner.startJob({ trigger: 'manual', steps: ['claim'], force: true })
  for (let minute = 0; minute < 15; minute++) {
    t.mock.timers.tick(60_000)
    for (let i = 0; i < 5; i++) await tick()
  }
  assert.equal(runner.isRunning(), true)
  alive = false
  await settle()
  assert.equal(lastJob()?.status, 'Finished')
})
