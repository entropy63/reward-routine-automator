import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { createContext, runInContext } from 'node:vm'

// 8.1.2: Chrome runs no animation frames in a hidden tab, and React shows
// streamed content from one, so background Rewards pages never finished.
function page(visibility: string) {
  const frames = new Map<number, (t: number) => void>()
  const timers = new Map<number, () => void>()
  const listeners: Array<() => void> = []
  let n = 0
  const window: any = {
    requestAnimationFrame: (f: any) => { frames.set(++n, f); return n },
    cancelAnimationFrame: (id: number) => { frames.delete(id) },
    setTimeout: (f: any) => { timers.set(++n, f); return n },
    clearTimeout: (id: number) => { timers.delete(id) },
  }
  const document = { visibilityState: visibility, addEventListener: (_: string, f: () => void) => listeners.push(f) }
  const context = createContext({ window, document, performance: { now: () => 7 }, Map })
  runInContext(stripTypeScriptTypes(readFileSync(new URL('../src/content/hidden-raf.ts', import.meta.url), 'utf8')), context)
  return { window, frames, timers, document, hide: () => { document.visibilityState = 'hidden'; listeners.forEach((f) => f()) } }
}
const runAll = (m: Map<number, any>) => { for (const f of [...m.values()]) f(1) }

test('a hidden page gets its frame from a timer, once', () => {
  const p = page('hidden'); let ran = 0
  p.window.requestAnimationFrame(() => ran++)
  runAll(p.timers); assert.equal(ran, 1)
  runAll(p.frames); runAll(p.timers); assert.equal(ran, 1)
})
test('a visible page keeps the browser frame and starts no timer', () => {
  const p = page('visible'); let ran = 0
  p.window.requestAnimationFrame(() => ran++)
  assert.equal(p.timers.size, 0)
  runAll(p.frames); assert.equal(ran, 1)
})
test('a cancelled frame never runs', () => {
  const p = page('hidden'); let ran = 0
  p.window.cancelAnimationFrame(p.window.requestAnimationFrame(() => ran++))
  runAll(p.timers); runAll(p.frames); assert.equal(ran, 0)
})
test('frames waiting when the tab is hidden still run', () => {
  const p = page('visible'); let ran = 0
  p.window.requestAnimationFrame(() => ran++)
  p.hide(); runAll(p.timers); assert.equal(ran, 1)
})

// 8.3.0: the automation window sits behind the user's window, and Windows
// counts a covered window as hidden, so search pages need the frames too.
test('the shim runs on every automated Bing page, not only Rewards', () => {
  const manifest = readFileSync(new URL('../manifest.config.ts', import.meta.url), 'utf8')
  const block = manifest.slice(manifest.lastIndexOf('{', manifest.indexOf('hidden-raf.ts')), manifest.indexOf('}', manifest.indexOf('hidden-raf.ts')))
  assert.match(block, /'https:\/\/rewards\.bing\.com\/\*'/)
  assert.match(block, /'https:\/\/www\.bing\.com\/\*'/)
})
