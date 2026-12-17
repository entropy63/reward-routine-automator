import { test } from 'node:test'
import assert from 'node:assert/strict'
import { KEY_MAX_MS, KEY_MIN_MS, planDuration, typingPlan } from '../src/core/typing.ts'
import { viaNote } from '../src/background/search.ts'

// A small seeded generator, so the rhythm tests are repeatable.
function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test('one wait between each pair of keys, inside a human range', () => {
  const query = 'how to fold a fitted sheet'
  const plan = typingPlan(query, seeded(1))
  assert.equal(plan.after.length, query.length - 1)
  for (const ms of plan.after) {
    assert.ok(ms >= KEY_MIN_MS, `${ms} too fast`)
    assert.ok(ms <= KEY_MAX_MS + 650, `${ms} too slow`)
  }
  assert.ok(plan.beforeFirst >= KEY_MIN_MS && plan.beforeFirst <= KEY_MAX_MS)
  assert.ok(plan.beforeSubmit >= 350 && plan.beforeSubmit <= 1000)
  assert.equal(typingPlan('a', seeded(2)).after.length, 0)
  assert.equal(typingPlan('', seeded(2)).after.length, 0)
})

test('typing averages 70-230 ms a key, with longer pauses between words', () => {
  const random = seeded(7)
  const letters: number[] = []
  const spaces: number[] = []
  for (let n = 0; n < 200; n++) {
    const query = 'best hiking boots for wide feet'
    const plan = typingPlan(query, random)
    plan.after.forEach((ms, i) => (query[i] === ' ' ? spaces : letters).push(ms))
  }
  const mean = (xs: number[]) => xs.reduce((a, b) => a + b, 0) / xs.length
  assert.ok(mean(letters) > 120 && mean(letters) < 185, `letters ${mean(letters)}`)
  assert.ok(mean(spaces) > mean(letters) + 60, `spaces ${mean(spaces)} vs letters ${mean(letters)}`)
  assert.ok(Math.max(...spaces) > 450, 'some word boundaries get a real pause')
})

test('a whole query takes seconds, not minutes', () => {
  const query = 'difference between baking soda and baking powder'
  const ms = planDuration(typingPlan(query, seeded(3)))
  assert.ok(ms > query.length * 70 && ms < query.length * 400, `${ms} ms`)
})

test('the step note says how the searches went out', () => {
  assert.equal(viaNote({ via: { url: 1, typed: 11, fallback: 0 } }), ' (11 typed, 1 via the address bar)')
  assert.equal(viaNote({ via: { url: 1, typed: 0, fallback: 2 }, typingTrouble: 'search box not found' }),
    ' (3 via the address bar), typing failed 2 times (search box not found)')
  assert.equal(viaNote({ via: { url: 0, typed: 4, fallback: 1 } }), ' (4 typed, 1 via the address bar), typing failed once')
  assert.equal(viaNote({ via: { url: 0, typed: 0, fallback: 0 } }), '')
  assert.equal(viaNote({}), '')
})
