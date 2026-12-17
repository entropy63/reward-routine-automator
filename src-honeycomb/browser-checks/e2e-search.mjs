import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const perSearch = Number(process.argv[2] || 3)
const ctx = await chromium.launchPersistentContext(out + '/s-' + Date.now(), {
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
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['s' + Math.random().toString(36).slice(2, 8) + ' topic', 'another ' + Math.random().toString(36).slice(2, 7)]]) }))
await ctx.route('https://rewards.bing.com/**', (route) => {
  const n = Math.min(9, searches.length * perSearch)
  return route.fulfill({ contentType: 'text/html', body: `<!doctype html><body><button aria-expanded="true" aria-controls="pp"><p class="text-labelControl">Today's points</p></button><section id="pp" role="dialog"><div><div>Bing search</div><div>${n}/9</div></div></section></body>` })
})
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'auto', minDelaySec: 2, maxDelaySec: 2 } }))
await new Promise(r => setTimeout(r, 1500))
const page = await ctx.newPage()
await page.goto(`chrome-extension://${new URL(sw.url()).host}/popup.html`)
console.log(await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] })))
for (let i = 0; i < 150; i++) {
  await page.waitForTimeout(2000)
  if (!(await sw.evaluate(async () => (await chrome.storage.local.get('job')).job))) break
}
console.log((await sw.evaluate(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))).slice(1).join('\n'))
console.log('searches:', searches)
await ctx.close()
