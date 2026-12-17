// End-to-end against fake Bing pages: routes www.bing.com / rewards.bing.com /
// api.bing.com to local fixtures (the Rewards pages are saved captures).
// Prints when each step finished, the total time and what was left open.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
import { readFileSync } from 'node:fs'
const caps = process.argv[2]
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/e2e-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
// The camera opens a file input; a picked file moves on to a results page,
// the way Bing's visual search does after the upload.
const home = `<!doctype html><html><body><form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form>
<div id="sbsbi" role="button" aria-label="Search using an image" style="width:20px;height:20px">cam</div>
<script>document.getElementById('sbsbi').onclick=()=>{const i=document.createElement('input');i.type='file';i.accept='image/*';i.id='sb_fileinput';i.onchange=()=>{location.href='/images/search?view=detailv2&iss=sbiupload&size='+i.files[0].size};document.body.append(i)}</script></body></html>`
const searches = []
const imageResults = []
await ctx.route('https://www.bing.com/**', (route) => {
  const url = new URL(route.request().url())
  if (url.pathname === '/images/search') { imageResults.push(url.searchParams.get('size')); return route.fulfill({ contentType: 'text/html', body: '<!doctype html><h1>visual search results</h1>' }) }
  if (url.pathname === '/search') { searches.push(url.searchParams.get('q')); return route.fulfill({ contentType: 'text/html', body: home.replace('<body>', '<body><h1>results</h1>') }) }
  return route.fulfill({ contentType: 'text/html', body: home })
})
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['alpha topic one', 'beta topic two', 'gamma topic three', 'delta topic four']]) }))
await ctx.route('https://rewards.bing.com/**', (route) => {
  const p = new URL(route.request().url()).pathname
  if (p.startsWith('/dashboard')) return route.fulfill({ contentType: 'text/html', body: readFileSync(caps + '/html2.html', 'utf8').replace(/<script[\s\S]*?<\/script>/gi, '') })
  if (p.startsWith('/earn')) return route.fulfill({ contentType: 'text/html', body: readFileSync(caps + '/account2-earn.html', 'utf8').replace(/<script[\s\S]*?<\/script>/gi, '') })
  return route.abort()
})
await ctx.route(/^https:\/\/(?!(www|api|rewards)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: 3, minDelaySec: 2, maxDelaySec: 2, keepEarningMax: 2 } }))
console.log('start', await sw.evaluate(() => new Promise((r) => chrome.runtime.onMessage.hasListeners() && r('ok'))))
const page = await ctx.newPage()
const id = new URL(sw.url()).host
await page.goto(`chrome-extension://${id}/popup.html`)
const t0 = Date.now()
await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runRoutine' }))
let job
for (let i = 0; i < 600; i++) {
  await page.waitForTimeout(500)
  job = await sw.evaluate(async () => (await chrome.storage.local.get('job')).job)
  if (i % 20 === 0) console.log(Math.round((Date.now() - t0) / 1000) + 's', job?.status)
  if (!job) break
}
const total = (Date.now() - t0) / 1000
const entries = await sw.evaluate(async () => (await chrome.storage.local.get('log')).log)
const started = entries.find((e) => e.text.startsWith('Started'))?.at ?? t0
console.log(entries.map((e) => `${String(Math.round((e.at - started) / 100) / 10).padStart(5)}s ${e.level} ${e.text}`).join('\n').replace(/\d{1,3}(,\d{3})+/g, 'N'))
console.log('searches seen by fake Bing:', searches)
console.log('image results pages loaded:', imageResults.length)
const stats = await sw.evaluate(async () => (await chrome.storage.local.get('stats')).stats)
console.log('stats keys found:', Object.entries(stats || {}).filter(([k, v]) => v != null).map(([k]) => k).join(','), 'search', stats?.searchPoints?.replace(/\d+/g, 'n'))
console.log('history entries:', (await sw.evaluate(async () => (await chrome.storage.local.get('history')).history))?.length)
const windows = await sw.evaluate(async () => (await chrome.windows.getAll({ populate: true })).map((w) => w.tabs.map((t) => t.url)))
console.log('windows left:', windows.length, JSON.stringify(windows))
console.log(`TOTAL ${total.toFixed(1)}s`)
await page.screenshot({ path: out + '/popup-after.png', fullPage: true })
await ctx.close()
const ok = !job && windows.length === 1 && entries.some((e) => /Finished in/.test(e.text))
console.log(ok ? 'E2E OK' : 'E2E FAILED')
process.exit(ok ? 0 : 1)
