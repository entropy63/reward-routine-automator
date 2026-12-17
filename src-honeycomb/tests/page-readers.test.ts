// Runs the injected page functions against saved Rewards pages. The saved
// pages hold real account data, so they are never part of this folder: point
// HONEYCOMB_CAPTURES at a folder of captures (the repo keeps them in
// .claude/html-references/). Without it these tests are skipped.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseHTML } from 'linkedom'
import { readRewardsStats } from '../src/page/read-stats.ts'
import { openSectionTiles } from '../src/page/rewards-actions.ts'

const dir = process.env.HONEYCOMB_CAPTURES || join(import.meta.dirname, '..', '..', '.claude', 'html-references')
const has = (name: string) => existsSync(join(dir, name))

function load(name: string): void {
  const { window, document } = parseHTML(readFileSync(join(dir, name), 'utf8'))
  const proto = (window as unknown as { Element: { prototype: Record<string, unknown> } }).Element.prototype
  proto.getBoundingClientRect = () => ({ left: 0, top: 0, width: 10, height: 10 })
  Object.assign(globalThis, { window, document, location: new URL('https://rewards.bing.com/earn') })
}

for (const [file, mode] of [['dash.html', 'cards'], ['dashboard.html', 'cards'], ['account2-dashboard.html', 'cards'], ['account2-earn.html', 'streaks'], ['html2.html', 'cards']] as const) {
  test(`stats reader answers on ${file}`, { skip: !has(file) && 'capture not available' }, async () => {
    load(file)
    const stats = await readRewardsStats(1500, mode)
    const found = Object.entries({ ...stats, ...stats.activities }).filter(([k, v]) => k !== 'activities' && v != null).map(([k]) => k)
    console.log(file, 'found:', found.join(', '))
    assert.ok(found.length > 0, 'the reader found nothing at all')
  })
}

test('keep-earning counter and tile opener agree on the Earn page', { skip: !has('account2-earn.html') && 'capture not available' }, async () => {
  load('account2-earn.html')
  const stats = await readRewardsStats(1500, 'streaks')
  const clicked: string[] = []
  const proto = (globalThis as unknown as { window: { HTMLElement: { prototype: { click: () => void } } } }).window.HTMLElement.prototype
  proto.click = function (this: { textContent: string }) { clicked.push(this.textContent.trim().slice(0, 30)) }
  const opened = await openSectionTiles(['keep earning', 'more activities', 'more ways to earn'], 0, true, 3000)
  console.log('keepEarning', stats.keepEarning, 'opened', opened)
  if (stats.keepEarning) assert.equal(opened, stats.keepEarning.open)
})
