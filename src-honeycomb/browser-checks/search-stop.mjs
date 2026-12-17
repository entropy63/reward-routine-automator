// Stop check: pressing Stop while a search is being typed ends the run within
// about a second, and no key reaches the page after it.
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/st-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
const page = `<!doctype html><html><body><form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form>
<script>document.addEventListener('keydown', () => navigator.sendBeacon('/__key'), true)</script></body></html>`
const keys = []
const searches = []
await ctx.route('https://www.bing.com/**', (route) => {
  const url = new URL(route.request().url())
  if (url.pathname === '/__key') { keys.push(Date.now()); return route.fulfill({ status: 204 }) }
  if (url.pathname === '/search') searches.push(Date.now())
  return route.fulfill({ contentType: 'text/html', body: page })
})
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['how to sharpen a kitchen knife ' + Math.random().toString(36).slice(2, 8)]]) }))
await ctx.route(/^https:\/\/(?!(www|api)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: 5, minDelaySec: 2, maxDelaySec: 2, querySources: ['bingSuggest'] } }))
const popup = await ctx.newPage()
await popup.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`)
await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] }))
// The second search is typed; stop a few keys into it.
const t0 = Date.now()
while (keys.length < 5 && Date.now() - t0 < 60000) await popup.waitForTimeout(20)
const stopAt = Date.now()
await popup.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' }))
let clearedAt = null
while (Date.now() - stopAt < 10000) {
  if (!(await sw.evaluate(async () => (await chrome.storage.local.get('job')).job))) { clearedAt = Date.now(); break }
  await popup.waitForTimeout(25)
}
await popup.waitForTimeout(1500)
const log = await sw.evaluate(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))
console.log(log.slice(-3).join('\n'))
const lateKeys = keys.filter((t) => t > stopAt + 300).length
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
check('Stop ends the run within about a second', clearedAt != null && clearedAt - stopAt <= 1200, clearedAt ? `${clearedAt - stopAt} ms` : 'still running')
check('no key reaches the page after Stop', lateKeys === 0, `${keys.length} keys typed, ${lateKeys} after Stop`)
check('the half-typed search was not submitted', searches.length === 1, `${searches.length} searches`)
await ctx.close()
const ok = results.every(Boolean)
console.log(ok ? 'STOP OK' : 'STOP FAILED')
process.exit(ok ? 0 : 1)
