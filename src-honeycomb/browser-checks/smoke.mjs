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
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 })
const id = new URL(sw.url()).host
console.log('worker', sw.url())
const errors = []
const page = await ctx.newPage()
page.on('pageerror', (e) => errors.push('popup: ' + e.message))
page.on('console', (m) => m.type() === 'error' && errors.push('popup console: ' + m.text()))
await page.goto(`chrome-extension://${id}/popup.html`)
await page.waitForSelector('.primary')
console.log('popup buttons:', await page.locator('button').allInnerTexts())
console.log('plan:', await page.locator('.plan li').allInnerTexts())
await page.screenshot({ path: out + '/popup.png', fullPage: true })
const dash = await ctx.newPage()
dash.on('pageerror', (e) => errors.push('dash: ' + e.message))
await dash.goto(`chrome-extension://${id}/dashboard.html`)
await dash.waitForSelector('#settings .card')
console.log('settings cards:', await dash.locator('#settings h2').allInnerTexts())
// change a setting and verify it persists
await dash.locator('select').first().selectOption('fixed')
await dash.waitForTimeout(300)
console.log('saved mode:', await sw.evaluate(async () => (await chrome.storage.sync.get('settings')).settings?.searchMode))
await dash.setViewportSize({ width: 1200, height: 900 })
await dash.screenshot({ path: out + '/dashboard.png', fullPage: true })
// alarms + worker state
console.log('alarms:', await sw.evaluate(async () => (await chrome.alarms.getAll()).map(a => a.name)))
// a run: starts, opens a window, stop works
const reply = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runRoutine' }))
console.log('run reply', reply)
await page.waitForTimeout(3000)
console.log('job status:', await sw.evaluate(async () => (await chrome.storage.local.get('job')).job?.status))
console.log('windows:', await sw.evaluate(async () => (await chrome.windows.getAll()).length))
const second = await page.evaluate(() => chrome.runtime.sendMessage({ type: 'runRoutine' }))
console.log('second run reply', second)
await page.screenshot({ path: out + '/popup-running.png', fullPage: true })
console.log('stop', await page.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' })))
await page.waitForTimeout(2500)
console.log('after stop job:', await sw.evaluate(async () => (await chrome.storage.local.get('job')).job), 'windows:', await sw.evaluate(async () => (await chrome.windows.getAll()).length))
console.log('log:', await sw.evaluate(async () => (await chrome.storage.local.get('log')).log.map(e => e.level + ' ' + e.text)))
// a web page must not be able to load extension pages
const web = await ctx.newPage()
await web.goto('data:text/html,<p>x</p>')
console.log('web access to dashboard:', await web.evaluate(async (u) => { try { const r = await fetch(u); return r.status } catch (e) { return 'blocked' } }, `chrome-extension://${id}/dashboard.html`))
console.log('errors:', errors)
await ctx.close()
