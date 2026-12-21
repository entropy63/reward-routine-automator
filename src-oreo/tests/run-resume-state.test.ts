import test from 'node:test'
import assert from 'node:assert/strict'
import { KEYS } from '../src/shared/storage.ts'
import { claimRoutineResume, readRunState } from '../src/background/core/run-state.ts'
import { holdRoutineTab, releaseRoutineTabs, noteRoutineWindow, markWindowSelfClosing, handleRoutineWindowRemoved } from '../src/background/core/tabs.ts'

const NOW = Date.now()
function fakeChrome(initial: unknown) {
  const store: Record<string, unknown> = { [KEYS.runState]: initial }
  const updates: Array<[number, Record<string, unknown>]> = []
  const gone = new Set<number>()
  const c = {
    storage: { local: {
      get: async (k: string) => ({ [k]: structuredClone(store[k]) }),
      set: async (o: Record<string, unknown>) => { Object.assign(store, structuredClone(o)) },
    } },
    tabs: { update: async (id: number, p: Record<string, unknown>) => { if (gone.has(id)) throw new Error('No tab'); updates.push([id, p]); return {} },
      get: async (id: number) => ({ id, windowId: 5 }) },
    windows: { get: async (id: number) => ({ id, type: 'normal' }) },
  }
  return { c, store, updates, gone }
}
const base = (r: object) => ({ v: 1, stopEpoch: 0, activity: null, batch: null, rightSizeRun: null,
  captures: { capturing: ['dailySet'], opened: {} },
  routine: { startDay: 'd', pendingSteps: [], pendingTabs: [], skipped: [], startedAt: NOW - 1000, ownerUntilAt: NOW - 1,
    stepQueue: ['claim', 'search'], ...r } })

test('claimRoutineResume hands the remaining steps to the queue and counts the resume', async () => {
  const f = fakeChrome(base({ resumeCount: 2 }))
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    const d = await claimRoutineResume(180_000)
    assert.deepEqual(d, { action: 'resume', steps: ['claim', 'search'] })
    const s = await readRunState()
    assert.deepEqual(s.routine!.pendingSteps, ['claim', 'search'])
    assert.equal(s.routine!.resumeCount, 3)
    assert.equal(s.routine!.recovering, true)
    assert.ok(s.routine!.ownerUntilAt! > Date.now())
    assert.deepEqual(s.captures.capturing, [])
  } finally { globalThis.chrome = orig }
})

test('two racing claims: exactly one resumes, the other waits (one run at a time)', async () => {
  const f = fakeChrome(base({}))
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    const [a, b] = await Promise.all([claimRoutineResume(180_000), claimRoutineResume(180_000)])
    assert.deepEqual([a.action, b.action].sort(), ['resume', 'wait'])
    assert.equal((await readRunState()).routine!.resumeCount, 1)
  } finally { globalThis.chrome = orig }
})

test('a live search batch blocks the claim', async () => {
  const f = fakeChrome({ ...base({}), batch: { runId: 1, remaining: 3, tabId: null, nextRunAt: null, retryCount: 0, attemptId: 0, attemptStartedAt: 0 } })
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try { assert.equal((await claimRoutineResume(180_000)).action, 'wait') } finally { globalThis.chrome = orig }
})

test('too-old routine is marked interrupted with a reason and queue emptied', async () => {
  const f = fakeChrome(base({ startedAt: NOW - 31 * 60_000 }))
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    const d = await claimRoutineResume(180_000)
    assert.equal(d.action, 'interrupt')
    const s = await readRunState()
    assert.deepEqual(s.routine!.pendingSteps, [])
    assert.equal(s.routine!.recovering, true)
    assert.match(s.routine!.interruptedReason!, /30 minutes/)
  } finally { globalThis.chrome = orig }
})

test('holdRoutineTab mutes and disables discard while a routine runs; tolerates a gone tab', async () => {
  const f = fakeChrome(base({}))
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    await holdRoutineTab(11)
    assert.deepEqual(f.updates, [[11, { muted: true, autoDiscardable: false }]])
    f.gone.add(12)
    await holdRoutineTab(12) // must not throw
  } finally { globalThis.chrome = orig }
})

test('holdRoutineTab does nothing when no run is live', async () => {
  const f = fakeChrome({ ...base({}), routine: null })
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try { await holdRoutineTab(11); assert.deepEqual(f.updates, []) } finally { globalThis.chrome = orig }
})

test('releaseRoutineTabs unmutes and re-allows discard for every tracked tab', async () => {
  const f = fakeChrome({ ...base({ pendingTabs: [3] }), captures: { capturing: [], opened: { claim: [4] } },
    batch: { runId: 1, remaining: 1, tabId: 9, nextRunAt: null, retryCount: 0, attemptId: 0, attemptStartedAt: 0 } })
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    await releaseRoutineTabs()
    assert.deepEqual(f.updates.map(u => u[0]).sort(), [3, 4, 9])
    assert.ok(f.updates.every(u => u[1].muted === false && u[1].autoDiscardable === true))
  } finally { globalThis.chrome = orig }
})

test('window close stops the run for the routine window only, and not for a self-close', async () => {
  const f = fakeChrome(base({}))
  const orig = globalThis.chrome; globalThis.chrome = f.c as never
  try {
    await noteRoutineWindow(5)
    assert.equal((await readRunState()).routine!.windowId, 5)
    let stops = 0
    const stop = async () => { stops++ }
    await handleRoutineWindowRemoved(99, stop)
    assert.equal(stops, 0)
    markWindowSelfClosing(5)
    await handleRoutineWindowRemoved(5, stop)
    assert.equal(stops, 0, 'the run closed it itself')
    // a different run window, not self-closed
    await noteRoutineWindow(6) // first window sticks
    assert.equal((await readRunState()).routine!.windowId, 5)
    const f2 = fakeChrome(base({ windowId: 6 }))
    globalThis.chrome = f2.c as never
    await handleRoutineWindowRemoved(6, stop)
    assert.equal(stops, 1)
  } finally { globalThis.chrome = orig }
})
