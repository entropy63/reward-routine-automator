// Screenshots of every popup and dashboard state, from made-up storage values
// (never real account data), in light and dark, narrow and wide. Also checks
// that nothing overflows horizontally and that the pages log no errors.
//   npm run build && HONEYCOMB_OUT=/tmp/pw-ui node browser-checks/ui-screens.mjs
import { chromium } from 'playwright-core'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
mkdirSync(out, { recursive: true })
const ctx = await chromium.launchPersistentContext(out + '/screens-' + Date.now(), {
  executablePath: process.env.CHROME_PATH || '/usr/bin/google-chrome',
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
    '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-sandbox'],
})
await ctx.route(/^https?:\/\//, (route) => route.abort())
let [sw] = ctx.serviceWorkers()
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 })
const id = new URL(sw.url()).host
// A fresh profile may start the routine at browser start; stop it so it
// cannot write over the seeded values.
{
  const page = await ctx.newPage()
  await page.goto(`chrome-extension://${id}/popup.html`)
  await page.evaluate(() => chrome.runtime.sendMessage({ type: 'stop' })).catch(() => null)
  await page.waitForTimeout(500)
  await page.close()
}
const results = []
const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
const errors = []

// ---- made-up data ------------------------------------------------------------
const now = Date.now()
const day = (offset) => {
  const d = new Date(now)
  d.setDate(d.getDate() - offset)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const history = []
let balance = 1620
for (let i = 34; i >= 0; i--) {
  if (i === 9 || i === 10 || i === 22) continue // days the browser was not opened
  balance += i === 16 ? -1300 : 70 + ((i * 37) % 180) + (i % 6 === 0 ? 120 : 0)
  history.push({ day: day(i), points: balance })
}
const balanceText = balance.toLocaleString('en-US')
const stats = {
  at: now - 5 * 60_000, availablePoints: balanceText, readyToClaim: '0', dailyStreak: '6 days', stampBonus: '3/12',
  membership: 'Gold Member', searchPoints: '40/60',
  activities: { bingSearch: 'Day 4 of 7 · 1/1', dailySet: 'Day 2 of 7 · 3/3', bingApp: '0/1', visualSearch: '0/1' },
  keepEarning: { open: 2, total: 5 },
}
const at = (min) => now - min * 60_000
const log = [
  { at: at(60 * 26), level: 'info', step: 'routine', text: 'Started the routine (startup).' },
  { at: at(60 * 26 - 1), level: 'ok', step: 'stats', text: 'Read stats: 3,920 points, search 0/60, daily set 0/3, 5 of 5 activities open' },
  { at: at(60 * 26 - 6), level: 'error', step: 'imageSearch', text: 'Image search: failed, the visual search dialog never offered a file input' },
  { at: at(60 * 26 - 9), level: 'warn', step: 'routine', text: 'Finished in 9 min, 1 step(s) failed.' },
  { at: at(20), level: 'info', step: 'routine', text: 'Started the routine (manual).' },
  { at: at(19), level: 'ok', step: 'stats', text: `Read stats: ${balanceText} points, search 40/60, daily set 3/3, 2 of 5 activities open` },
  { at: at(18), level: 'ok', step: 'claim', text: 'Claim points: nothing waiting to claim' },
  { at: at(18), level: 'info', step: 'dailySet', text: 'Daily set: skipped, daily set already complete' },
  { at: at(15), level: 'ok', step: 'keepEarning', text: 'Keep earning: opened 3 (3 tabs)' },
]
const jobResults = [
  { step: 'stats', status: 'done', note: `${balanceText} points, search 40/60`, at: at(19) },
  { step: 'claim', status: 'done', note: 'nothing waiting to claim', at: at(18) },
  { step: 'dailySet', status: 'skipped', note: 'daily set already complete', at: at(18) },
  { step: 'keepEarning', status: 'done', note: 'opened 3 (3 tabs)', at: at(15) },
]
const job = {
  id: 'demo', trigger: 'manual', force: false, queue: ['imageSearch'], current: 'search',
  search: { remaining: 7, round: 1, startPair: [40, 60], submitted: 13, failures: 0 }, searchCountOverride: null,
  recoveryRound: 0, results: jobResults, startedAt: at(4.2), heartbeatAt: now + 10 * 60_000, status: 'Searched 13; next in 9s',
}
const lastJob = {
  ...job, queue: [], current: null, search: null, status: 'Finished', heartbeatAt: at(6), startedAt: at(20),
  results: [...jobResults,
    { step: 'imageSearch', status: 'failed', note: 'the visual search dialog never offered a file input', at: at(9) },
    { step: 'search', status: 'done', note: '7 searches, 60/60 points, cap reached', at: at(6) }],
}
const doneStats = { ...stats, at: at(6), searchPoints: '60/60', keepEarning: { open: 0, total: 5 } }
const settings = (patch = {}) => ({ accent: '#f2a20c', goalPoints: 7500, prowlEnabled: true, scheduleEnabled: true, ...patch })

async function seed(local, sync) {
  await sw.evaluate(async ([l, s]) => {
    await chrome.storage.local.clear()
    await chrome.storage.local.set(l)
    await chrome.storage.sync.set({ settings: s })
  }, [local, sync])
}

// Anything poking out past the body's right edge (the popup is a fixed-width
// body; Chrome widens the popup itself for its scrollbar).
async function overflow(page) {
  return page.evaluate(() => {
    const limit = document.body.getBoundingClientRect().right
    const wide = [...document.querySelectorAll('body *')].filter((el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && (r.right > limit + 0.5 || r.left < -0.5) && !el.closest('.visually-hidden')
    }).map((el) => `${el.tagName.toLowerCase()}.${String(el.className.baseVal ?? el.className).split(' ')[0]}`)
    return { scroll: document.body.scrollWidth > document.body.clientWidth + 0.5, wide: wide.slice(0, 5) }
  })
}

async function popupShot(name, local, sync) {
  await seed(local, sync)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`))
  await page.setViewportSize({ width: 380, height: 1600 })
  await page.goto(`chrome-extension://${id}/popup.html`)
  await page.waitForSelector('body.ready')
  await page.waitForTimeout(1200)
  await page.locator('body').screenshot({ path: `${out}/popup-${name}.png` })
  const tall = await page.evaluate(() => document.body.scrollHeight)
  console.log(`popup ${name}: ${tall}px tall${tall > 600 ? ' (scrolls past 600)' : ''}`)
  const o = await overflow(page)
  check(`popup ${name}: no horizontal overflow`, !o.scroll && !o.wide.length, JSON.stringify(o))
  await page.close()
}

async function dashShot(name, local, sync, widths = [1280, 420]) {
  await seed(local, sync)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`${name}: ${e.message}`))
  page.on('console', (m) => m.type() === 'error' && errors.push(`${name} console: ${m.text()}`))
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 })
    if (page.url() === 'about:blank') {
      await page.goto(`chrome-extension://${id}/dashboard.html`)
      await page.waitForSelector('body.ready')
    }
    await page.waitForTimeout(1000)
    await page.screenshot({ path: `${out}/dashboard-${name}-${width}.png`, fullPage: true })
    const o = await overflow(page)
    check(`dashboard ${name} at ${width}px: no horizontal overflow`, !o.scroll && !o.wide.length, JSON.stringify(o))
  }
  await page.close()
}

// The chart read by keyboard: focus shows today's bar, arrows move along.
async function chartShot(local, sync) {
  await seed(local, sync)
  const page = await ctx.newPage()
  page.on('pageerror', (e) => errors.push(`chart: ${e.message}`))
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`chrome-extension://${id}/dashboard.html`)
  await page.waitForSelector('body.ready')
  await page.focus('.chart-frame')
  const first = await page.locator('.chart-tip').innerText()
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft')
  await page.waitForTimeout(200)
  const readout = await page.locator('.chart .visually-hidden[aria-live]').innerText()
  check('chart: focus shows today, arrows read other days', /^Today/.test(first) && readout.length > 0 && !/^Today/.test(readout), `${first.replace(/\n/g, ' ')} / ${readout}`)
  await page.locator('.chart-panel').screenshot({ path: `${out}/dashboard-chart-keyboard.png` })
  await page.close()
}

const only = process.argv[2] || ''
const want = (n) => !only || n.startsWith(only)

if (want('popup')) {
  await popupShot('idle', { stats, history, log }, settings())
  await popupShot('running', { stats, history, log, job }, settings())
  await popupShot('finished', { stats: doneStats, history, log, lastJob }, settings())
  await popupShot('first-run', { log: log.slice(0, 0) }, settings({ goalPoints: 0 }))
  await popupShot('signed-out', {
    log, lastJob: { ...lastJob, results: [{ step: 'stats', status: 'failed', note: 'nothing could be read (are you signed in to Bing?)', at: at(7) }] },
  }, settings())
  await popupShot('dark-idle', { stats, history, log }, settings({ appearance: 'dark' }))
  await popupShot('dark-running', { stats, history, log, job }, settings({ appearance: 'dark' }))
  await popupShot('violet', { stats, history, log }, { goalPoints: 7500 })
  await popupShot('stale', { stats: { ...stats, at: now - 26 * 3600_000 }, history, log }, settings())
}
if (want('dash')) {
  await dashShot('light', { stats, history, log, lastJob }, settings({ appearance: 'light' }))
  await dashShot('dark', { stats, history, log, job }, settings({ appearance: 'dark' }), [1280, 420])
  await dashShot('first-run', { log: [] }, settings({ appearance: 'light', goalPoints: 0 }), [960])
  await chartShot({ stats, history, log, lastJob }, settings({ appearance: 'light' }))
}

console.log('errors:', errors)
check('no page errors', errors.length === 0, errors.join(' | '))
await ctx.close()
const ok = results.every(Boolean)
console.log(ok ? 'ALL UI SCREEN CHECKS PASS' : 'SOME UI SCREEN CHECKS FAILED')
process.exit(ok ? 0 : 1)
