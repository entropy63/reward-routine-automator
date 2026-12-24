import test, { beforeEach } from 'node:test'
import assert from 'node:assert/strict'

// 8.1.1 bug hunt, run-engine side: the real modules against a small in-memory chrome.
let local: Record<string, any> = {}
let sync: Record<string, any> = {}
let alarms: Record<string, any> = {}
const area = (get: () => Record<string, any>) => ({
  get: async (k?: any) => { const s = get(); if (k == null) return structuredClone(s); const keys = Array.isArray(k) ? k : typeof k === 'string' ? [k] : Object.keys(k); return structuredClone(Object.fromEntries(keys.filter((x) => x in s).map((x) => [x, s[x]]))) },
  set: async (v: any) => { Object.assign(get(), structuredClone(v)) },
  remove: async (k: any) => { for (const x of [k].flat()) delete get()[x] },
})
;(globalThis as any).chrome = {
  storage: { local: area(() => local), sync: area(() => sync), session: area(() => ({})), onChanged: { addListener() {} } },
  alarms: { get: async (n: string) => alarms[n], create: async (n: string, o: any) => { alarms[n] = { name: n, scheduledTime: o.when ?? Date.now() + (o.delayInMinutes ?? 0) * 60000 } }, clear: async (n: string) => delete alarms[n] },
  runtime: { getURL: (p: string) => `chrome-extension://oreo/${p}`, id: 'oreo' }, tabs: {}, windows: {}, action: {}, scripting: {},
}
const { KEYS } = await import('../src/shared/storage.ts')
const run = await import('../src/background/core/run-state.ts')
const { ensureProwlScheduled, PROWL_ALARM } = await import('../src/background/routine/prowl.ts')
const sched = await import('../src/background/routine/scheduled.ts')
const { scheduledDue } = await import('../src/background/pure/schedule.ts')
const { pickFinishSweep } = await import('../src/background/pure/finish-sweep.ts')
const { localDayKey } = await import('../src/background/core/day.ts')

beforeEach(() => { local = {}; sync = {}; alarms = {} })
const hhmm = (d: Date) => `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`

test('an activity left by a dead worker is dropped; a live one is not', async () => {
  local[KEYS.runState] = { v: 1, stopEpoch: 3, activity: { label: 'Stats' } }
  await run.clearDeadActivity()
  assert.equal((await run.readRunState()).activity, null)
  await run.beginActivity('Claim')
  await run.clearDeadActivity()
  assert.equal((await run.readRunState()).activity?.label, 'Claim')
})

test('a prowl wait that is nearly over is kept', async () => {
  sync.settings = { randomSearchEnabled: true, prowlMinIntervalMin: 15, prowlMaxIntervalMin: 45 }
  const at = Date.now() + 3 * 60000
  alarms[PROWL_ALARM] = { name: PROWL_ALARM, scheduledTime: at }
  await ensureProwlScheduled()
  assert.equal(alarms[PROWL_ALARM].scheduledTime, at)
  alarms[PROWL_ALARM].scheduledTime = Date.now() + 90 * 60000
  await ensureProwlScheduled()
  assert.ok(alarms[PROWL_ALARM].scheduledTime <= Date.now() + 46 * 60000)
})

const seed = (stats: any, partial?: boolean) => {
  local[KEYS.runState] = { v: 1, stopEpoch: 1, routine: { startDay: '2026-12-24', pendingSteps: [], pendingTabs: [], skipped: [], ...(partial ? { partial } : {}) } }
}
test('only a full, answered routine marks the day done', async () => {
  seed(null); await run.consumeRoutine(1, true)
  assert.equal(local[KEYS.lastRoutineDay], '2026-12-24')
  delete local[KEYS.lastRoutineDay]
  seed(null); assert.ok(await run.consumeRoutine(1, false))
  assert.equal(local[KEYS.lastRoutineDay], undefined, 'no page answered')
  seed(null, true); assert.ok(await run.consumeRoutine(1, true))
  assert.equal(local[KEYS.lastRoutineDay], undefined, 'only selected steps')
})

test('switching the schedule on after its time waits for the next day', async () => {
  const now = new Date(2026, 11, 24, 14, 0)
  const base = { enabled: true, scheduledTime: '00:20', lastHandledDay: null, now }
  assert.equal(scheduledDue({ ...base, armedAt: new Date(2026, 11, 24, 13, 59).getTime() }).due, false)
  assert.equal(scheduledDue({ ...base, armedAt: new Date(2026, 11, 23, 9, 0).getTime() }).due, true)
  assert.equal(scheduledDue({ ...base, armedAt: 0 }).due, true)
  // Off first, then on: armed now. Already on when this version arrived: armed at 0.
  sync.settings = { scheduledRunEnabled: false }; await sched.ensureScheduledRun()
  sync.settings = { scheduledRunEnabled: true, scheduledRunTime: '00:20' }; await sched.ensureScheduledRun()
  assert.ok(local[KEYS.scheduleArmed].at > 0)
  local = {}; await sched.ensureScheduledRun()
  assert.equal(local[KEYS.scheduleArmed].at, 0)
})

test('a time inside quiet hours is held until they end', async () => {
  const now = new Date()
  const start = new Date(now.getTime() - 60000), end = new Date(now.getTime() + 60 * 60000)
  if (start.getDate() !== now.getDate()) return // first minute of a day
  sync.settings = { scheduledRunEnabled: true, scheduledRunTime: hhmm(start), quietHoursEnabled: true, quietHoursStart: hhmm(start), quietHoursEnd: hhmm(end) }
  await sched.runScheduledIfDue('heartbeat')
  const held = local[KEYS.postponedRoutine]
  assert.equal(held.source, 'scheduled')
  assert.ok(held.until > Date.now())
  assert.equal(alarms[sched.POSTPONED_ALARM].scheduledTime, held.until)
  assert.equal(local[KEYS.lastScheduledDay], localDayKey(now))
})

test('the finish sweep spares redeem pages and never mistakes another site for our dashboard', () => {
  const own = 'chrome-extension://oreo/dashboard.html'
  const ids = pickFinishSweep([
    { id: 1, url: 'https://rewards.bing.com/redeem/sku/1' }, { id: 2, url: 'https://www.bing.com/search?q=dashboard.html' },
    { id: 3, url: `${own}?q=x` }, { id: 4, url: 'https://example.org/dashboard.html' },
  ], { keepIds: [], keepPinned: true, dashboardMatch: own })
  assert.deepEqual(ids, [2])
})
