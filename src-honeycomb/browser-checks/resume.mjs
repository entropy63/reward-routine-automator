// Resume check: starts a fixed 6-search run against a fake Bing, kills the
// service worker after 2 searches (as Chrome does when it suspends an idle
// worker), backdates the heartbeat (any wake resumes an orphaned run, however
// fresh its heartbeat), wakes the worker and expects the remaining searches
// to finish without repeating the first ones, and the routine window closed.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/r-' + Date.now(), {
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
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['q' + Math.random().toString(36).slice(2, 8)]]) }))
await ctx.route(/^https:\/\/(?!(www|api)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = new URL(sw.url()).host
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: 6, minDelaySec: 2, maxDelaySec: 2 } }))
// The install handler opens the dashboard, and Chrome puts it in a blank tab
// if one is showing: let it land first, or it takes over the popup's tab.
for (let i = 0; i < 50 && !ctx.pages().some((p) => p.url().endsWith('/dashboard.html')); i++) await new Promise((r) => setTimeout(r, 100))
const page = await ctx.newPage()
await page.goto(`chrome-extension://${id}/popup.html`)
console.log('start', await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] })))
while (searches.length < 2) await page.waitForTimeout(250)
const cdp = await ctx.newCDPSession(page)
await cdp.send('ServiceWorker.enable')
await cdp.send('ServiceWorker.stopAllWorkers')
const killedAt = searches.length
console.log('worker stopped after', killedAt, 'searches')
await page.waitForTimeout(3000)
const stalled = searches.length
const job = await page.evaluate(async () => (await chrome.storage.local.get('job')).job)
console.log('persisted job:', job && { current: job.current, search: job.search })
await page.evaluate(async () => {
  const { job } = await chrome.storage.local.get('job')
  job.heartbeatAt = Date.now() - 120_000
  await chrome.storage.local.set({ job })
})
// Wake the worker with an ordinary message.
console.log('wake reply', await page.evaluate(() => chrome.runtime.sendMessage({ type: 'resetHistory' }).catch((e) => String(e))))
for (let i = 0; i < 90; i++) {
  await page.waitForTimeout(1000)
  const j = await page.evaluate(async () => (await chrome.storage.local.get('job')).job)
  if (!j) break
}
const log = await page.evaluate(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))
console.log(log.join('\n'))
console.log('searches before kill:', killedAt, 'during the pause:', stalled - killedAt, 'total:', searches.length)
// The resumed run picks up the routine window the stopped worker left (it
// survives in session storage) and closes it at the end like any other.
const windows = await page.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => w.tabs.map((t) => t.url)))
console.log('windows left:', windows.length, JSON.stringify(windows))
const ok = searches.length >= 6 && searches.length <= 7 && log.some((l) => l.includes('Resuming')) && windows.length === 1
console.log(ok ? 'RESUME OK' : 'RESUME FAILED')
await ctx.close()
process.exit(ok ? 0 : 1)
