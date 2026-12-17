// Smoke test of the built extension in a fresh profile: the popup and the
// dashboard render, a setting persists, a run starts, refuses a second run
// and stops, and a web page cannot load extension pages.
//   npm run build && HONEYCOMB_OUT=/tmp/pw node browser-checks/smoke.mjs
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/profile-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
// Every web request gets a blank stand-in page: nothing reaches the network,
// and a run keeps waiting for Rewards values (about 20 s per page) instead
// of failing at once, so the running state can be checked without a race.
await ctx.route(/^https?:\/\//, (route) => route.fulfill({
  status: 200, contentType: 'text/html', body: '<!doctype html><title>Stand-in</title><p>Stand-in page for the smoke test.</p>',
}))
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 })
const id = new URL(sw.url()).host
console.log('worker', sw.url())

const results = []
const check = (name, ok, detail = '') => {
  results.push(ok)
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail !== '' ? `: ${typeof detail === 'string' ? detail : JSON.stringify(detail)}` : ''}`)
}
const errors = []
// Console errors from the pages, minus the worker's own activity-log lines
// ("[stats] Read stats: failed ..."), which Chrome also reports here.
const consoleError = (where) => (m) => {
  if (m.type() === 'error' && !/^\[[\w-]+\] /.test(m.text())) errors.push(`${where} console: ${m.text()}`)
}
const local = (key) => sw.evaluate(async (k) => (await chrome.storage.local.get(k))[k] ?? null, key)
async function until(fn, ms = 5000) {
  const end = Date.now() + ms
  for (;;) {
    const value = await fn()
    if (value || Date.now() > end) return value
    await new Promise((r) => setTimeout(r, 150))
  }
}

// ---- popup ------------------------------------------------------------------
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push('popup: ' + e.message))
page.on('console', consoleError('popup'))
await page.goto(`chrome-extension://${id}/popup.html`)
await page.waitForSelector('body.ready')
// A fresh profile may start the routine at browser start; begin from idle.
await page.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' })).catch(() => null)
await until(async () => (await local('job')) == null)
const runButton = page.locator('#hero button.run')
await runButton.filter({ hasText: 'Run routine' }).waitFor({ timeout: 5000 }).catch(() => null)
check('popup shows Run routine', (await runButton.innerText()).includes('Run routine'), await runButton.innerText())
const cells = await page.locator('.comb .cell').count()
check('popup draws one comb cell per routine step', cells === 5, cells)
const plan = await page.locator('.plan .plan-row').allInnerTexts()
check('popup lists the plan', plan.length === 6, plan.map((t) => t.replace(/\s+/g, ' ')))
await page.screenshot({ path: out + '/popup.png', fullPage: true })

// ---- dashboard: settings render and persist ----------------------------------
const dash = await ctx.newPage()
dash.on('pageerror', (e) => errors.push('dash: ' + e.message))
dash.on('console', consoleError('dash'))
await dash.goto(`chrome-extension://${id}/dashboard.html`)
await dash.waitForSelector('body.ready')
const groups = await dash.locator('#settings .sheet-group .group-intro h2').allInnerTexts()
check('dashboard renders the settings groups', groups.length >= 8, groups)
await dash.locator('label.seg', { has: dash.locator('input[name="searchMode"][value="fixed"]') }).click()
const mode = await until(() => sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings?.searchMode === 'fixed'), 3000)
check('search mode change persists', mode === true)
await dash.reload()
await dash.waitForSelector('body.ready')
check('search mode survives a reload', await dash.locator('input[name="searchMode"][value="fixed"]').isChecked())
await dash.setViewportSize({ width: 1200, height: 900 })
await dash.screenshot({ path: out + '/dashboard.png', fullPage: true })
const alarms = await sw.evaluate(async () => (await chrome.alarms.getAll()).map((a) => a.name))
console.log('alarms:', alarms)

// ---- a run: starts, refuses a second, stops ----------------------------------
const reply = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runRoutine' }))
check('run starts', reply?.ok === true, reply)
const job = await until(() => local('job'))
check('a job is recorded', !!job, job?.status ?? null)
check('popup switches to Stop', await runButton.filter({ hasText: 'Stop' }).waitFor({ timeout: 5000 }).then(() => true, () => false))
check('popup shows the running panel', await page.locator('.live:not([hidden])').waitFor({ timeout: 5000 }).then(() => true, () => false))
console.log('windows:', await sw.evaluate(async () => (await chrome.windows.getAll()).length))
const second = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runRoutine' }))
check('a second run is refused while one is running', second?.ok === false, second)
await page.screenshot({ path: out + '/popup-running.png', fullPage: true })
const stop = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' }))
check('stop is accepted', stop?.ok === true, stop)
const cleared = await until(async () => (await local('job')) == null, 8000)
check('stop clears the job', cleared === true)
check('popup returns to Run routine', await runButton.filter({ hasText: 'Run routine' }).waitFor({ timeout: 5000 }).then(() => true, () => false))
console.log('windows after stop:', await sw.evaluate(async () => (await chrome.windows.getAll()).length))
console.log('log:', ((await local('log')) ?? []).slice(-8).map((e) => `${e.level} ${e.text}`))

// ---- a web page must not be able to load extension pages ------------------------
const web = await ctx.newPage()
await web.goto('data:text/html,<p>x</p>')
const access = await web.evaluate(async (u) => { try { const r = await fetch(u); return r.status } catch { return 'blocked' } }, `chrome-extension://${id}/dashboard.html`)
check('web pages cannot load the dashboard', access === 'blocked', access)

check('no page errors', errors.length === 0, errors.join(' | '))
await ctx.close()
const ok = results.every(Boolean)
console.log(ok ? 'SMOKE PASS' : 'SMOKE FAIL')
process.exit(ok ? 0 : 1)
