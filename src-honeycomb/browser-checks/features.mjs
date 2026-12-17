// Feature checks against a fake Bing:
//  1. a page without a search box still gets searched (address-bar fallback)
//  2. the toolbar badge counts the searches left
//  3. closing the routine's window stops the run
//  4. backup export and import from the dashboard
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/f-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome', headless: false, acceptDownloads: true,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
const searches = []
// No #sb_form_q anywhere: typing must fail and the fallback must carry the search.
await ctx.route('https://www.bing.com/**', (route) => {
  const url = new URL(route.request().url())
  if (url.pathname === '/search') searches.push(url.searchParams.get('q'))
  return route.fulfill({ contentType: 'text/html', body: '<!doctype html><body><p>consent wall</p></body>' })
})
await ctx.route('https://api.bing.com/**', (route) => route.fulfill({ contentType: 'application/json', body: JSON.stringify(['x', ['q' + Math.random().toString(36).slice(2, 8)]]) }))
await ctx.route(/^https:\/\/(?!(www|api)\.bing\.com)/, (r) => r.abort())
let [sw] = ctx.serviceWorkers(); if (!sw) sw = await ctx.waitForEvent('serviceworker')
const id = new URL(sw.url()).host
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: 3, minDelaySec: 2, maxDelaySec: 2 } }))
const page = await ctx.newPage()
await page.goto(`chrome-extension://${id}/popup.html`)
const logOf = () => page.evaluate(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))
const job = () => page.evaluate(async () => (await chrome.storage.local.get('job')).job)

// 1 + 2
await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] }))
let badges = new Set()
for (let i = 0; i < 120 && (await job()); i++) {
  badges.add(await sw.evaluate(() => chrome.action.getBadgeText({})))
  await page.waitForTimeout(500)
}
let log = await logOf()
check('address-bar fallback', searches.length === 3 && log.some((l) => l.includes('3 searches (3 via the address bar)')), `${searches.length} searches; ${log.at(-2)}`)
check('badge counts down and clears', badges.has('3') && badges.has('2') && (await sw.evaluate(() => chrome.action.getBadgeText({}))) === '', [...badges].join(','))

// 3
await sw.evaluate(() => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: 10, minDelaySec: 5, maxDelaySec: 5 } }))
await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] }))
let windowId = null
for (let i = 0; i < 40 && windowId == null; i++) {
  await page.waitForTimeout(250)
  windowId = await sw.evaluate(async () => (await chrome.storage.session.get('workspace')).workspace?.windowId ?? null)
}
await page.waitForTimeout(1500)
await sw.evaluate((w) => chrome.windows.remove(w), windowId)
for (let i = 0; i < 40 && (await job()); i++) await page.waitForTimeout(250)
log = await logOf()
check('closing the window stops the run', !(await job()) && log.some((l) => l.includes('window was closed')) && searches.length < 13, `${searches.length - 3} searches before close`)

// 4
const dash = await ctx.newPage()
await dash.goto(`chrome-extension://${id}/dashboard.html`)
await dash.waitForSelector('text=Export backup')
const [download] = await Promise.all([dash.waitForEvent('download'), dash.click('text=Export backup')])
const saved = readFileSync(await download.path(), 'utf8')
check('export', JSON.parse(saved).settings.searchCount === 10, download.suggestedFilename())
const edited = JSON.parse(saved)
edited.settings.searchCount = 17
edited.history = [{ day: '2026-12-01', points: 100 }, { day: '2026-12-02', points: 175 }]
await dash.setInputFiles('input[type=file]', { name: 'b.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(edited)) })
await dash.waitForTimeout(800)
const after = await sw.evaluate(async () => ({ n: (await chrome.storage.sync.get('settings')).settings.searchCount, h: (await chrome.storage.local.get('history')).history }))
check('import', after.n === 17 && after.h?.length === 2, JSON.stringify(after))
await dash.setViewportSize({ width: 1200, height: 900 })
await dash.screenshot({ path: out + '/dashboard-features.png', fullPage: true })

await ctx.close()
const ok = results.every(Boolean)
console.log(ok ? 'ALL FEATURE CHECKS PASS' : 'SOME FEATURE CHECKS FAILED')
process.exit(ok ? 0 : 1)
