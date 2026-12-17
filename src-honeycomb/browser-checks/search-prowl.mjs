// Prowl check: a background round (trigger "prowl", 2-5 searches) ends with
// one cheap read of the search pair, notes "now X/Y" and stores it, so the
// next tick sees the cap and stops prowling. Against a fake Rewards page
// whose pair grows 3 points a search (cap 9); the minute alarm is fired by
// hand instead of waited for.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const CAP = 9
const ctx = await chromium.launchPersistentContext(out + '/p-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
const home = `<!doctype html><html><body><form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form></body></html>`
const searches = []
await ctx.route('https://www.bing.com/**', (route) => {
  const url = new URL(route.request().url())
  if (url.pathname === '/search') searches.push(url.searchParams.get('q'))
  return route.fulfill({ contentType: 'text/html', body: home })
})
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['p' + Math.random().toString(36).slice(2, 8) + ' topic']]) }))
await ctx.route('https://rewards.bing.com/**', (route) => {
  const n = Math.min(CAP, searches.length * 3)
  return route.fulfill({ contentType: 'text/html', body: `<!doctype html><body><button aria-expanded="true" aria-controls="pp"><p class="text-labelControl">Today's points</p></button><section id="pp" role="dialog"><div><div>Bing search</div><div>${n}/${CAP}</div></div></section></body>` })
})
await ctx.route(/^https:\/\/(?!(www|api|rewards)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate(() => chrome.storage.sync.set({ settings: { prowlEnabled: true, quietHoursEnabled: false, minDelaySec: 2, maxDelaySec: 2 } }))
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
const state = () => sw.evaluate(async () => {
  const got = await chrome.storage.local.get(['job', 'log', 'stats', 'schedule'])
  return { job: got.job ?? null, log: (got.log ?? []).map((e) => e.level + ' ' + e.text), stats: got.stats ?? null, schedule: got.schedule ?? {} }
})
// Due now, and the minute alarm fired by hand.
const tick = () => sw.evaluate(async () => {
  const { schedule } = await chrome.storage.local.get('schedule')
  await chrome.storage.local.set({ schedule: { ...(schedule || {}), nextProwlAt: Date.now() - 1000 } })
  await chrome.alarms.create('tick', { when: Date.now() + 100 })
})

for (let round = 1; round <= 4; round++) {
  const before = searches.length
  await tick()
  let s = await state()
  for (let i = 0; i < 40 && !s.job; i++) { await new Promise((r) => setTimeout(r, 250)); s = await state() }
  if (!s.job) {
    check('the next tick does not start a round once the cap is reached', s.stats?.searchPoints === `${CAP}/${CAP}` && (s.schedule.nextProwlAt ?? 0) > Date.now(),
      `stats ${s.stats?.searchPoints}, next round in ${Math.round(((s.schedule.nextProwlAt ?? 0) - Date.now()) / 60000)} min`)
    break
  }
  for (let i = 0; i < 240 && s.job; i++) { await new Promise((r) => setTimeout(r, 500)); s = await state() }
  const note = s.log.filter((l) => l.includes('Web searches:')).at(-1) || ''
  const want = `${Math.min(CAP, searches.length * 3)}/${CAP}`
  console.log(`round ${round}: ${searches.length - before} searches; ${note}`)
  check(`round ${round} notes and stores the pair it reached`, note.includes(`, now ${want}`) && s.stats?.searchPoints === want, `stored ${s.stats?.searchPoints}`)
  check(`round ${round} searched 2-5 times`, searches.length - before >= 2 && searches.length - before <= 5, String(searches.length - before))
}
await ctx.close()
const ok = results.length > 0 && results.every(Boolean)
console.log(ok ? 'PROWL OK' : 'PROWL FAILED')
process.exit(ok ? 0 : 1)
