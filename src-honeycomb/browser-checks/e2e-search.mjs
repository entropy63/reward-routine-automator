// The automatic search loop against a fake Bing and a fake Rewards page whose
// "Bing search" pair grows by <points per search> for every search (cap 9).
//   node browser-checks/e2e-search.mjs 3   one batch of 3 reaches 9/9
//   node browser-checks/e2e-search.mjs 1   the first batch of 3 shows 1 point a
//                                          search; the next batch is sized for it
// Also measures each search: how it went out (typed into the box or through
// the results URL), how long the typing took, and the overhead between two
// searches (the gap minus the configured pause). The fake results page has a
// late image, like Bing's thumbnails and ads, so waiting for its full load
// shows up as overhead.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const perSearch = Number(process.argv[2] || 3)
const CAP = 9
const PAUSE_MS = 2000
const SLOW_IMAGE_MS = 2500
const ctx = await chromium.launchPersistentContext(out + '/s-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
const page = (title) => `<!doctype html><html><head><title>${title}</title></head><body>
<form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form>
<img src="/th/slow.png" alt="">
<script>let first = true; document.addEventListener('keydown', () => { if (first) { first = false; navigator.sendBeacon('/__key') } }, true)</script>
</body></html>`
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=', 'base64')
const events = [] // { t, kind: 'key' | 'search' | 'read', q?, viaUrl? }
const searches = []
await ctx.route('https://www.bing.com/**', async (route) => {
  const url = new URL(route.request().url())
  if (url.pathname === '/th/slow.png') {
    await new Promise((r) => setTimeout(r, SLOW_IMAGE_MS))
    return route.fulfill({ contentType: 'image/png', body: PNG }).catch(() => {})
  }
  if (url.pathname === '/__key') {
    events.push({ t: Date.now(), kind: 'key' })
    return route.fulfill({ status: 204 })
  }
  if (url.pathname === '/search') {
    searches.push(url.searchParams.get('q'))
    // The fake form sends q alone; the results URL Honeycomb loads adds form=QBLH.
    events.push({ t: Date.now(), kind: 'search', q: url.searchParams.get('q'), viaUrl: url.searchParams.has('form') })
  }
  return route.fulfill({ contentType: 'text/html', body: page('Bing') })
})
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['s' + Math.random().toString(36).slice(2, 8) + ' topic', 'another ' + Math.random().toString(36).slice(2, 7)]]) }))
await ctx.route('https://rewards.bing.com/**', (route) => {
  events.push({ t: Date.now(), kind: 'read' })
  const n = Math.min(CAP, searches.length * perSearch)
  return route.fulfill({ contentType: 'text/html', body: `<!doctype html><body><button aria-expanded="true" aria-controls="pp"><p class="text-labelControl">Today's points</p></button><section id="pp" role="dialog"><div><div>Bing search</div><div>${n}/${CAP}</div></div></section></body>` })
})
await ctx.route(/^https:\/\/(?!(www|api|rewards)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate((ms) => chrome.storage.sync.set({ settings: { searchMode: 'auto', minDelaySec: ms / 1000, maxDelaySec: ms / 1000 } }), PAUSE_MS)
await new Promise(r => setTimeout(r, 1500))
const popup = await ctx.newPage()
await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`)
const started = Date.now()
console.log(await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] })))
for (let i = 0; i < 150; i++) {
  await popup.waitForTimeout(1000)
  if (!(await sw.evaluate(async () => (await chrome.storage.local.get('job')).job))) break
}
const elapsed = Date.now() - started
const log = (await sw.evaluate(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))).slice(1)
const rate = await sw.evaluate(async () => (await chrome.storage.local.get('searchRate')).searchRate ?? null)
console.log(log.join('\n'))
console.log('searches:', searches)

// Per-search timing. A search "starts" at its first keystroke (typed) or at
// its request (results URL). Gaps that span a Rewards read are batch
// boundaries, not per-search overhead.
const rows = []
let prev = null
let lastKey = null
let readSince = false
for (const e of events) {
  if (e.kind === 'read') { readSince = true; continue }
  if (e.kind === 'key') { lastKey = e.t; continue }
  const startT = lastKey ?? e.t
  rows.push({
    q: e.q, how: e.viaUrl ? 'results URL' : 'typed',
    typingMs: lastKey != null ? e.t - lastKey : 0,
    overheadMs: prev != null && !readSince ? startT - prev - PAUSE_MS : null,
  })
  prev = e.t
  lastKey = null
  readSince = false
}
for (const r of rows) console.log(`  ${r.how.padEnd(11)} typing ${String(r.typingMs).padStart(5)} ms  overhead ${r.overheadMs == null ? '    -' : String(r.overheadMs).padStart(5)} ms  ${JSON.stringify(r.q)}`)
const overheads = rows.map((r) => r.overheadMs).filter((v) => v != null)
const mean = (xs) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null)
console.log(`per-search overhead: mean ${mean(overheads)} ms over ${overheads.length} gaps (pause ${PAUSE_MS} ms excluded); whole step ${Math.round(elapsed / 1000)} s`)

const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
const note = log.find((l) => l.includes('Web searches:')) || ''
check('the cap is reached', note.includes(`${CAP}/${CAP} points, cap reached`), note)
check('only the searches the day needs', searches.length === Math.ceil(CAP / perSearch), `${searches.length} searches`)
check('typed after the first of each batch', rows.every((r, i) => i === 0 || r.how === 'typed' || rows[i - 1] == null || r.overheadMs == null), rows.map((r) => r.how[0]).join(''))
if (perSearch !== 3) check('the rate is learned', rate?.pointsPerSearch === perSearch, JSON.stringify(rate))
await ctx.close()
const ok = results.every(Boolean)
console.log(ok ? 'E2E SEARCH OK' : 'E2E SEARCH FAILED')
process.exit(ok ? 0 : 1)
