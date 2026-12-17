// Runs the injected page functions against saved Rewards pages and proves
// them equal to Gingerbread 6.11.0's live-tuned originals: the same capture,
// the same mode, the same answer. The saved pages hold real account data, so
// they are never part of this folder: point HONEYCOMB_CAPTURES at a folder of
// captures (the repo keeps them in .claude/html-references/). Without it
// these tests are skipped.
//
// Honeycomb's readers are "one step" functions the worker calls every 500 ms;
// Gingerbread's poll inside the page with setTimeout. Both run here on mocked
// timers, so a 20-second read takes no real time.
//
// One difference is deliberate and the only one allowed: Honeycomb does not
// count or open tiles whose link leaves the web (a microsoft-edge:// tile
// only opens an app prompt in Chrome and Brave) or goes nowhere ("#", empty).
// So Gingerbread runs on the same page with exactly those links removed, and
// Honeycomb must match it there AND give the same answer on the full page.
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
import { readStatsStep } from '../src/page/read-stats.ts'
import { openTilesStep } from '../src/page/rewards-actions.ts'
import { readRewardsStats as gingerbreadStats } from '../../src-gingerbread/src/background/injections/stats-read.ts'
import { openRewardsSectionTiles as gingerbreadTiles } from '../../src-gingerbread/src/background/injections/rewards-tiles.ts'

const dir = process.env.HONEYCOMB_CAPTURES || join(import.meta.dirname, '..', '..', '.claude', 'html-references')
const has = (name: string) => existsSync(join(dir, name))
const CAPTURES = ['dash.html', 'dashboard.html', 'html2.html', 'account2-dashboard.html', 'account2-earn.html']
const MODES = ['cards', 'streaks', 'search'] as const
const READ_MS = 12000

type Win = { HTMLElement: { prototype: { click: () => void } } }

function load(name: string, withoutDeadLinks = false): Win {
  const { window, document } = parseHTML(readFileSync(join(dir, name), 'utf8'))
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 10 })
  Object.assign(globalThis, { window, document, location: new URL('https://rewards.bing.com/earn') })
  if (withoutDeadLinks) {
    for (const a of Array.from(document.querySelectorAll('a[href]')) as { getAttribute(n: string): string | null; remove(): void }[]) {
      if (deadLink(a.getAttribute('href'))) a.remove()
    }
  }
  return window as unknown as Win
}

// A link that leaves the web or goes nowhere (Honeycomb's tile rule).
function deadLink(raw: string | null): boolean {
  if (raw == null) return false
  try {
    return !raw.trim() || raw.trim() === '#' || !/^https?:$/.test(new URL(raw, 'https://rewards.bing.com/earn').protocol)
  } catch {
    return true
  }
}

// Clicked elements as short descriptors: comparing DOM nodes structurally
// (or printing them in a failure) would walk the whole document.
type Node = { tagName: string; textContent: string | null; getAttribute(n: string): string | null }
const describe = (el: unknown) => {
  const n = el as Node
  return `${n.tagName} ${n.getAttribute('href') ?? ''} ${(n.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 48)}`
}

const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve()
}

function quietConsole(t: TestContext): void {
  for (const k of ['log', 'warn'] as const) t.mock.method(console, k, () => {})
}

// Gingerbread's promise-based reader, driven by mocked timers.
async function runGingerbread(t: TestContext, mode: string): Promise<unknown> {
  let result: unknown
  let settled = false
  void gingerbreadStats(READ_MS, mode).then((r: unknown) => { result = r; settled = true })
  for (let i = 0; i < 200 && !settled; i++) {
    await flush()
    if (!settled) t.mock.timers.tick(500)
  }
  await flush()
  assert.ok(settled, 'gingerbread reader never answered')
  return result
}

// Honeycomb's step reader, driven the way the worker drives it.
function runHoneycomb(t: TestContext, mode: (typeof MODES)[number]) {
  const id = `test-${mode}-${Math.random()}`
  for (let i = 0; i < 200; i++) {
    const reply = readStatsStep(id, READ_MS, mode)
    if (reply.done) return reply
    t.mock.timers.tick(500)
  }
  throw new Error('honeycomb reader never answered')
}

for (const file of CAPTURES) {
  for (const mode of MODES) {
    test(`stats reader on ${file} (${mode}) equals Gingerbread 6.11.0`, { skip: !has(file) && 'capture not available' }, async (t) => {
      quietConsole(t)
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 })
      load(file, true)
      const before = await runGingerbread(t, mode)
      const stripped = runHoneycomb(t, mode)
      load(file)
      const reply = runHoneycomb(t, mode)
      assert.deepEqual(reply.stats, before)
      assert.deepEqual(stripped.stats, reply.stats)
      const found = Object.entries({ ...reply.stats, ...reply.stats.activities })
        .filter(([k, v]) => k !== 'activities' && v != null).map(([k]) => k)
      t.diagnostic(`found: ${found.join(', ') || 'nothing'}${reply.complete ? '' : ' (read ran to its deadline)'}`)
      if (mode !== 'search') assert.ok(found.length > 0, 'the reader found nothing at all')
    })
  }
}

// The tile openers: which tiles each one clicks, in order.
async function clicksOf(t: TestContext, win: Win, run: () => Promise<number>): Promise<{ result: number; clicked: string[] }> {
  const clicked: string[] = []
  t.mock.method(win.HTMLElement.prototype, 'click', function (this: unknown) { clicked.push(describe(this)) })
  const result = await run()
  return { result, clicked }
}

const SECTIONS = [
  { name: 'keep earning', names: ['keep earning', 'more activities', 'more ways to earn'], max: 0, skipSpent: true },
  { name: 'daily set', names: ['daily set', 'daily sets'], max: 3, skipSpent: false },
]

for (const file of CAPTURES) {
  for (const section of SECTIONS) {
    test(`${section.name} opener on ${file} clicks what Gingerbread 6.11.0 clicks`, { skip: !has(file) && 'capture not available' }, async (t) => {
      quietConsole(t)
      t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 2_000_000 })
      const stripped = load(file, true)
      const before = await clicksOf(t, stripped, async () => {
        let result = NaN
        let settled = false
        void gingerbreadTiles(section.names, section.max, section.name, section.skipSpent).then((r: number) => { result = r; settled = true })
        for (let i = 0; i < 400 && !settled; i++) {
          await flush()
          if (!settled) t.mock.timers.tick(100)
        }
        assert.ok(settled, 'gingerbread opener never answered')
        return result
      })
      t.mock.restoreAll()
      quietConsole(t)
      const win = load(file)
      const after = await clicksOf(t, win, async () => {
        const id = `tiles-${Math.random()}`
        for (let i = 0; i < 400; i++) {
          const reply = openTilesStep(id, section.names, section.max, section.skipSpent, 30000)
          if (reply.done) return reply.opened
          t.mock.timers.tick(reply.wait)
        }
        throw new Error('honeycomb opener never answered')
      })
      t.diagnostic(`gingerbread ${before.result} (${before.clicked.length} clicks), honeycomb ${after.result} (${after.clicked.length} clicks)`)
      // Same elements, same order. Gingerbread answers 0 where Honeycomb
      // says -1 ("not on this page"): both mean "try the other page".
      assert.deepEqual(after.clicked, before.clicked)
      assert.equal(Math.max(after.result, 0), before.result)
    })
  }
}

test('keep-earning counter and tile opener agree on the Earn page', { skip: !has('account2-earn.html') && 'capture not available' }, (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 3_000_000 })
  const win = load('account2-earn.html')
  const reply = runHoneycomb(t, 'streaks')
  t.mock.method(win.HTMLElement.prototype, 'click', () => {})
  let opened = NaN
  const id = `ke-${Math.random()}`
  for (let i = 0; i < 400; i++) {
    const r = openTilesStep(id, ['keep earning', 'more activities', 'more ways to earn'], 0, true, 30000)
    if (r.done) { opened = r.opened; break }
    t.mock.timers.tick(r.wait)
  }
  t.diagnostic(`keepEarning ${JSON.stringify(reply.stats.keepEarning)} opened ${opened}`)
  if (reply.stats.keepEarning) assert.equal(opened, reply.stats.keepEarning.open)
})
