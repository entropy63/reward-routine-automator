import test from 'node:test'
import assert from 'node:assert/strict'
import { createContext, runInContext } from 'node:vm'
import { typeSearchPiece } from '../src/background/injections/typed-search.ts'

// Evaluate the serialized function in a fresh page-like realm. No module
// helpers are present, exactly as with chrome.scripting.executeScript({func}).
// The page now holds NO pacing timers of its own (the worker paces; see
// pure/search-pacing.ts); the one timer left is the queued submit click.
function page(options: { missingInput?: boolean; missingSubmit?: boolean; hangStorage?: boolean } = {}) {
  let now = 1_000_000
  let serial = 0
  let clicks = 0
  let state: any = { stopEpoch: 0, batch: { runId: 2, attemptId: 1, attemptStartedAt: now } }
  const timers = new Map<number, { at: number; fire: () => void }>()
  const events: string[] = []
  const input = { value: '', focus() {}, dispatchEvent(event: any) { events.push(event.type) } }
  const form = { querySelector: () => null }
  const button = { click() { clicks++ } }
  const context = createContext({
    console,
    Date: class extends Date { static now() { return now } },
    setTimeout: (fire: () => void, ms: number) => { const id = ++serial; timers.set(id, { at: now + ms, fire }); return id },
    clearTimeout: (id: number) => { timers.delete(id) },
    document: { querySelector: (selector: string) => selector === '#sb_form_q' ? (options.missingInput ? null : input)
      : selector === '#sb_form' ? (options.missingSubmit ? null : form)
      : selector === '#sb_form_go' ? (options.missingSubmit ? null : button) : null },
    KeyboardEvent: class { type: string; constructor(type: string) { this.type = type } },
    InputEvent: class { type: string; constructor(type: string) { this.type = type } },
    chrome: { storage: { local: { get: async () => options.hangStorage ? new Promise(() => {}) : { runState: structuredClone(state) } } } },
  })
  runInContext(`var piece = ${typeSearchPiece.toString()}`, context)
  const lease = (attemptId = 1, expiresAt = now + 60000) => `{runId:2, attemptId:${attemptId}, stopEpoch:0, expiresAt:${expiresAt}}`
  return {
    input, events, clicks: () => clicks, timers,
    stop() { state = { stopEpoch: 1, batch: null } },
    advance(ms: number) { now += ms },
    // JSON round trip: objects built inside the vm realm have another prototype.
    async call(op: string, text = '', attemptId = 1, expiresAt?: number) {
      const result = await (runInContext(`piece(${JSON.stringify(op)}, ${JSON.stringify(text)}, ${lease(attemptId, expiresAt)})`, context) as Promise<any>)
      return JSON.parse(JSON.stringify(result))
    },
    async drain() {
      await new Promise(resolve => setImmediate(resolve))
      for (let budget = 0; timers.size && budget < 100; budget++) {
        const [id, timer] = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0]
        timers.delete(id)
        now = timer.at
        timer.fire()
        await new Promise(resolve => setImmediate(resolve))
      }
      assert.equal(timers.size, 0, 'page timers must settle')
    },
  }
}

test('open, type pieces, submit: character events fire and exactly one click is queued', async () => {
  const h = page()
  assert.deepEqual(await h.call('open'), { ok: true })
  assert.deepEqual(await h.call('type', 'ca'), { ok: true })
  assert.deepEqual(await h.call('type', 't'), { ok: true })
  assert.equal(h.input.value, 'cat')
  assert.equal(h.events.filter(type => type === 'input').length, 4) // 1 clearing + 3 typed
  assert.equal(h.timers.size, 0, 'typing itself must not use page timers')
  assert.deepEqual(await h.call('submit'), { ok: true })
  await h.drain()
  assert.equal(h.clicks(), 1)
})

test('missing input is an explicit failure the worker can recognise', async () => {
  const h = page({ missingInput: true })
  assert.deepEqual(await h.call('open'), { ok: false, reason: 'missing-input' })
  assert.equal(h.clicks(), 0)
})

test('missing submit control is reported as such', async () => {
  const h = page({ missingSubmit: true })
  assert.deepEqual(await h.call('open'), { ok: false, reason: 'missing-submit' })
})

test('typing without an open attempt, or past the lease, is refused', async () => {
  const h = page()
  assert.equal((await h.call('type', 'x')).ok, false)
  await h.call('open')
  h.advance(61000)
  const late = await h.call('type', 'x', 1, 1_000_000 + 60000)
  assert.deepEqual(late, { ok: false, reason: 'stopped-or-expired' })
  assert.equal(h.input.value, '')
})

test('Stop before submit prevents the click', async () => {
  const h = page()
  await h.call('open')
  await h.call('type', 'cat')
  h.stop()
  assert.equal((await h.call('submit')).ok, false)
  await h.drain()
  assert.equal(h.clicks(), 0)
})

test('a newer attempt supersedes an older one on the same page', async () => {
  const h = page()
  await h.call('open', '', 1)
  await h.call('open', '', 2)
  assert.equal((await h.call('type', 'old', 1)).ok, false)
  assert.equal(h.input.value, '')
})

test('Stop after submit reply but before the queued click still prevents submission', async () => {
  const h = page()
  await h.call('open')
  await h.call('type', 'cat')
  const result = await h.call('submit')
  assert.equal(result.ok, true) // the worker still requires a navigation receipt
  h.stop()
  await h.drain()
  assert.equal(h.clicks(), 0)
})

test('submit never hangs when the storage checkpoint never answers', async () => {
  const h = page({ hangStorage: true })
  await h.call('open')
  await h.call('type', 'cat')
  const pending = h.call('submit')
  await h.drain()
  assert.deepEqual(await pending, { ok: false, reason: 'stopped-or-expired' })
  assert.equal(h.clicks(), 0)
})
