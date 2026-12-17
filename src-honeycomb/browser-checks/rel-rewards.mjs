// Reliability check against a LIVE-LIKE fake Rewards site: content appears
// after delays, the "Today's points" card opens its flyout only on a full
// pointer press (a bare click() is ignored, as react-aria does on the live
// page), the flyout is modal (collapsed sections cannot open under it), the
// Streaks and Keep-earning sections start collapsed, "Ready to claim" opens a
// panel whose button claims, and the activity tiles open real tabs.
//
// The full routine (search step off: it has its own checks) runs twice:
//   normal  the routine window is left alone
//   hidden  the routine window is minimized the moment it opens, so every
//           Rewards page runs hidden, with Chrome's real timer throttling
// Both runs must read every value, claim, open every unfinished tile, send
// the image, finish, and leave no routine window or tab behind.
//   stop    a third run presses Stop (from the popup) while the opened
//           keep-earning tabs are registering: the run must end within
//           seconds and nothing it opened may stay or come back.
//
// Why not Playwright: it turns on focus emulation for every page it can see,
// which keeps hidden pages "visible" and unthrottled. This check starts
// Chrome itself and speaks the DevTools protocol directly: one browser-level
// request interceptor serves the fake site, and the only target it attaches
// to is the extension's service worker. No page is ever attached.
//
// Usage: npm run build && node browser-checks/rel-rewards.mjs [normal|hidden|stop|all]
// Env:   HONEYCOMB_DIST (default ../dist), HONEYCOMB_OUT (profiles; default
//        /tmp/pw), CHROME_PATH (default /usr/bin/google-chrome)
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { mkdirSync } from 'node:fs'

const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
const chromePath = process.env.CHROME_PATH || '/usr/bin/google-chrome'
const which = process.argv[2] || 'all'
mkdirSync(out, { recursive: true })
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- the fake site --------------------------------------------------------

function freshState() {
  const tile = (id, title, done = false) => ({ id, title, done, href: `https://www.bing.com/search?q=${encodeURIComponent(title)}&rwid=${id}` })
  return {
    balance: 12345,
    level: 'Gold',
    today: 45,
    search: [15, 60],
    claim: 150,
    claimed: 0,
    visual: false,
    ds: [tile('ds1', 'Daily quiz'), tile('ds2', 'This or that'), tile('ds3', 'Daily poll')],
    ke: [tile('ke1', 'Learn about tides'), tile('ke2', 'Explore a city'), tile('ke3', 'Word of the day'), tile('ke4', 'Weekly quiz', true)],
  }
}

// Runs in the fake page (serialized into it). S is the server's state at
// load time; every timer here is the page's own, so a hidden page's
// throttling slows it the way it slows the live site.
function fakeRewards(S, kind) {
  const T0 = Date.now()
  let ticks = 0
  setInterval(() => { ticks++ }, 250)
  const probe = (what) => fetch(`/__probe?kind=${kind}&what=${what}&vis=${document.visibilityState}&ms=${Date.now() - T0}&ticks=${ticks}`, { method: 'POST' }).catch(() => {})
  document.addEventListener('visibilitychange', () => probe('visibility'))
  setInterval(() => probe('tick'), 2000)
  probe('load')

  const h = (tag, attrs, ...kids) => {
    const el = document.createElement(tag)
    for (const [k, v] of Object.entries(attrs || {})) el.setAttribute(k, v)
    for (const kid of kids.flat()) if (kid != null) el.append(kid)
    return el
  }
  const later = (ms, fn) => setTimeout(fn, ms)
  const slot = (id) => document.getElementById(id)
  const flyoutOpen = () => !!document.getElementById('pts-flyout')

  // react-aria's press: pointerdown and pointerup from a pointer with a size
  // (a zero-sized one is a screen-reader tap), then the click.
  function onFullPress(el, fn) {
    let down = 0
    let up = 0
    el.addEventListener('pointerdown', (e) => { down = e.width > 0 || e.height > 0 ? Date.now() : 0 })
    el.addEventListener('pointerup', () => { up = down ? Date.now() : 0 })
    el.addEventListener('click', () => {
      const full = down && up && Date.now() - down < 2000
      down = up = 0
      if (full) fn()
      else probe('bare-click-ignored')
    })
  }

  function card(tag, label, value, attrs) {
    return h(tag, attrs || (tag === 'a' ? { href: '/redeem' } : { type: 'button' }),
      h('p', { class: 'text-labelControl' }, label), h('p', { class: 'text-pageHeader' }, value))
  }
  function pointsCard() {
    const el = card('button', "Today's points", String(S.today), { type: 'button', 'aria-expanded': 'false', 'aria-controls': 'pts-flyout' })
    onFullPress(el, () => {
      if (el.getAttribute('aria-expanded') === 'true') return
      el.setAttribute('aria-expanded', 'true')
      probe('flyout-open')
      const fly = h('div', { id: 'pts-flyout', role: 'dialog' })
      document.body.append(fly)
      later(400, () => fly.append(
        h('div', null, h('p', null, 'Daily set'), h('span', null, '10/30')),
        h('div', null, h('p', null, 'Bing search'), h('span', null, `${S.search[0]}/${S.search[1]}`))))
    })
    return el
  }
  function claimTile() {
    const el = card('button', 'Ready to claim', String(S.claim), { type: 'button', 'aria-expanded': 'false' })
    onFullPress(el, () => {
      if (document.getElementById('claim-dialog')) return
      el.setAttribute('aria-expanded', 'true')
      later(500, () => {
        const dlg = h('section', { role: 'dialog', id: 'claim-dialog' }, h('h3', null, 'Claim points'))
        if (!S.claim) dlg.append(h('p', null, 'No points to claim right now.'))
        else {
          const btn = h('button', { type: 'button' }, `Claim ${S.claim} points`)
          btn.addEventListener('click', () => {
            fetch('/api/claim', { method: 'POST' }).then(() => later(800, () => dlg.replaceChildren(h('p', null, 'Successfully claimed!'))))
          })
          dlg.append(h('p', null, 'Points from your activities are ready.'), btn)
        }
        dlg.append(h('button', { type: 'button', 'aria-label': 'Close' }, 'x'))
        document.body.append(dlg)
      })
    })
    return el
  }
  // A react-aria Disclosure: any click on the trigger opens it, unless the
  // modal points flyout is open over it.
  function disclosure(id, label, heading, fill) {
    const panel = h('div', { id, class: 'react-aria-DisclosurePanel' })
    const toggle = h('button', { type: 'button', 'aria-expanded': 'false', 'aria-controls': id, 'aria-label': label }, label)
    toggle.addEventListener('click', () => {
      if (flyoutOpen()) { probe('disclosure-blocked-by-flyout'); return }
      if (toggle.getAttribute('aria-expanded') === 'true') return
      toggle.setAttribute('aria-expanded', 'true')
      later(300, () => fill(panel))
    })
    return h('div', { class: 'react-aria-Disclosure' }, heading, toggle, panel)
  }
  const tileEl = (t) => h('a', { href: t.href }, h('p', null, t.title), h('p', null, t.done ? 'Completed' : '+10 points'))
  const streak = (title, day, line) => h('div', { class: 'cursor-pointer' },
    h('div', null, h('div', null, h('p', { class: 'text-globalBody2Strong' }, title), h('span', { class: 'sr-only' }, day))),
    h('div', null, h('span', null, line)))

  const header = () => h('div', null, h('span', null, S.balance.toLocaleString('en-US')), h('img', { alt: `${S.level} member`, src: 'data:,' }))
  if (kind === 'dashboard') {
    later(1200, () => {
      slot('header').append(header())
      slot('cards').append(card('a', 'Available points', S.balance.toLocaleString('en-US')), pointsCard(),
        card('a', 'Daily streak', '4 days'), h('a', { href: '/stamps' }, h('div', null, h('p', { class: 'text-labelControl' }, 'Stamp bonus'), h('p', null, '2 of 6'))))
    })
    later(1800, () => slot('daily').append(h('section', null, h('h2', null, 'Daily set'), h('div', { class: 'grid' }, S.ds.map(tileEl)))))
    later(2000, () => slot('claim').append(claimTile()))
  } else {
    later(1200, () => {
      slot('header').append(header())
      slot('cards').append(pointsCard())
    })
    // The streak and keep-earning sections arrive 800 ms after the header
    // and the points card (their data comes in later).
    later(2000, () => slot('streaks').append(disclosure('streaks-panel', 'Streaks', h('h2', null, 'Your streaks'), (panel) => panel.append(
      streak('Bing search', 'Day 3 of 7', 'Bing search: 1/3'),
      streak('Daily set', 'Day 2 of 7', `Daily set: ${S.ds.filter((t) => t.done).length}/3`),
      streak('Bing app', 'Day 1 of 7', 'Bing app: 0/1'),
      streak('Visual search', 'Day 5 of 7', `Visual search: ${S.visual ? 1 : 0}/1`)))))
    // Keep earning renders with the streaks, as one page commit: the reader
    // (like Gingerbread's) takes a missing heading for "no such section"
    // once the streaks and the flyout have answered.
    later(2000, () => slot('keep').append(disclosure('ke-panel', 'Show more', h('h2', null, 'Keep earning'), (panel) => panel.append(
      ...S.ke.map(tileEl),
      h('a', { href: 'microsoft-edge://?ux=keepearning' }, h('p', null, 'Search in Microsoft Edge'), h('p', null, '+5 points'))))))
  }
}

function rewardsPage(state, kind) {
  return `<!doctype html><html><head><meta charset="utf-8"><title>Microsoft Rewards</title>
<style>body{font:14px sans-serif;margin:16px}a,button{display:inline-block;margin:6px;padding:10px;border:1px solid #ccc;min-width:120px;min-height:40px}.sr-only{position:absolute;width:1px;height:1px;overflow:hidden}</style>
</head><body><div id="header"></div><div id="cards"></div><div id="claim"></div><div id="daily"></div><div id="streaks"></div><div id="keep"></div>
<script>(${fakeRewards.toString()})(${JSON.stringify(state)}, ${JSON.stringify(kind)})</script></body></html>`
}

const bingHome = `<!doctype html><html><body><form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form>
<div id="sbsbi" role="button" aria-label="Search using an image" style="width:20px;height:20px">cam</div>
<script>document.getElementById('sbsbi').onclick=()=>{const i=document.createElement('input');i.type='file';i.accept='image/*';i.id='sb_fileinput';i.onchange=()=>{location.href='/images/search?view=detailv2&iss=sbiupload&size='+i.files[0].size};document.body.append(i)}</script></body></html>`

function makeServer(state, seen) {
  const html = (body) => ({ status: 200, type: 'text/html; charset=utf-8', body })
  return (rawUrl, method) => {
    const u = new URL(rawUrl)
    if (u.hostname === 'rewards.bing.com') {
      if (u.pathname === '/__probe') {
        if (u.searchParams.get('vis') === 'visible') seen.onVisible?.()
        seen.probes.push({ at: Date.now(), kind: u.searchParams.get('kind'), what: u.searchParams.get('what'), vis: u.searchParams.get('vis'), ms: Number(u.searchParams.get('ms')), ticks: Number(u.searchParams.get('ticks')) })
        return { status: 204, type: 'text/plain', body: '' }
      }
      if (u.pathname === '/api/claim' && method === 'POST') {
        state.claimed += state.claim
        state.balance += state.claim
        state.claim = 0
        return { status: 200, type: 'application/json', body: '{"ok":true}' }
      }
      if (u.pathname === '/' || u.pathname.startsWith('/dashboard')) { seen.pages.push('dashboard'); return html(rewardsPage(state, 'dashboard')) }
      if (u.pathname.startsWith('/earn')) { seen.pages.push('earn'); return html(rewardsPage(state, 'earn')) }
      return { status: 404, type: 'text/plain', body: 'not found' }
    }
    if (u.hostname === 'www.bing.com' || u.hostname === 'bing.com') {
      if (u.pathname === '/images/search') {
        if (u.searchParams.get('iss') === 'sbiupload') state.visual = true
        seen.visits.push('visual')
        return html('<!doctype html><h1>visual search results</h1>')
      }
      const rwid = u.searchParams.get('rwid')
      if (rwid) {
        for (const t of [...state.ds, ...state.ke]) if (t.id === rwid) t.done = true
        seen.visits.push(rwid)
        return html(`<!doctype html><h1>${rwid}</h1>`)
      }
      if (u.pathname === '/' || u.pathname === '/search') return html(bingHome)
      return { status: 404, type: 'text/plain', body: 'not found' }
    }
    if (u.hostname === 'api.bing.com') return { status: 200, type: 'application/json', body: '["x",[]]' }
    return null // everything else: blocked
  }
}

// ---- one run --------------------------------------------------------------

async function run(mode) {
  const state = freshState()
  const seen = { probes: [], pages: [], visits: [], onVisible: null }
  const serve = makeServer(state, seen)
  const profile = `${out}/rel-${mode}-${Date.now()}`
  const proc = spawn(chromePath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`,
    `--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-features=DisableLoadExtensionCommandLineSwitch',
    '--no-sandbox', '--no-first-run', '--no-default-browser-check',
    // Nothing reaches the network: requests are served by the interceptor,
    // and Chrome's own preconnects fail locally.
    '--no-proxy-server', '--host-resolver-rules=MAP * ~NOTFOUND', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] })
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = ''
    proc.stderr.on('data', (d) => { buf += d; const m = buf.match(/DevTools listening on (ws:\/\/\S+)/); if (m) resolve(m[1]) })
    setTimeout(() => reject(new Error('Chrome did not start')), 20000)
  })
  const ws = new WebSocket(wsUrl)
  await new Promise((r) => ws.addEventListener('open', r))
  let nextId = 0
  const pending = new Map()
  const send = (method, params = {}, sessionId) => new Promise((resolve) => {
    const id = ++nextId
    pending.set(id, resolve)
    ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
    // No answer in 15 s: an error reply instead of a hang.
    setTimeout(() => { if (pending.delete(id)) resolve({ id, error: { message: `${method} timed out` } }) }, 15000)
  })
  ws.addEventListener('message', (e) => {
    const m = JSON.parse(e.data)
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); return }
    if (m.method === 'Fetch.requestPaused') {
      const { requestId, request } = m.params
      let got = null
      try { got = serve(request.url, request.method) } catch (err) { console.error('serve failed', err) }
      if (!got) { void send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }); return }
      void send('Fetch.fulfillRequest', { requestId, responseCode: got.status, responseHeaders: [{ name: 'Content-Type', value: got.type }],
        body: Buffer.from(got.body).toString('base64') })
    }
  })
  await send('Fetch.enable', { patterns: [{ urlPattern: 'https://*', requestStage: 'Request' }, { urlPattern: 'http://*', requestStage: 'Request' }] })

  // The extension's service worker (a component extension has one too).
  let swSession = null
  async function findWorker() {
    for (let i = 0; i < 100 && !swSession; i++) {
      const { result } = await send('Target.getTargets')
      for (const t of result.targetInfos.filter((t) => t.type === 'service_worker' && t.url.endsWith('/background.js'))) {
        const att = await send('Target.attachToTarget', { targetId: t.targetId, flatten: true })
        const sessionId = att.result?.sessionId
        if (!sessionId) continue
        const r = await send('Runtime.evaluate', { expression: 'chrome.runtime.getManifest().short_name', returnByValue: true }, sessionId)
        if (r.result?.result?.value === 'Honeycomb') { swSession = sessionId; break }
        await send('Target.detachFromTarget', { sessionId })
      }
      if (!swSession) await sleep(200)
    }
    if (!swSession) throw new Error('extension worker not found')
  }
  async function sw(expression) {
    for (let attempt = 0; attempt < 3; attempt++) {
      if (!swSession) await findWorker()
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, swSession)
      if (r.error) { swSession = null; continue } // the worker restarted: find it again
      if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text)
      return r.result?.result?.value
    }
    throw new Error('worker unreachable')
  }
  await findWorker()

  const initialWindows = await sw('chrome.windows.getAll().then((ws) => ws.map((w) => w.id))')
  await sw(`chrome.storage.sync.set({ settings: {
    steps: { stats: true, claim: true, dailySet: true, keepEarning: true, imageSearch: true, search: false },
    runOnStartup: false, workWindow: 'separate', dailySetMax: 3, keepEarningMax: 0 } })`)
  if (mode === 'hidden') {
    // Minimize the routine window the moment it exists.
    await sw(`(() => {
      chrome.windows.onCreated.addListener((w) => chrome.windows.update(w.id, { state: 'minimized' }).catch(() => {}))
      return true
    })()`)
    // Headless Chrome shows a tab that becomes active in a minimized window
    // as visible (a real minimized window keeps every tab hidden). The fake
    // pages report each visibility change at once, so a Rewards page that
    // turns visible has its window restored and minimized again (the
    // restore itself shows the page for a moment: not acted on again).
    let fixedAt = 0
    seen.onVisible = () => {
      if (Date.now() - fixedAt < 2000) return
      fixedAt = Date.now()
      reminimize()
    }
    const reminimize = () => void sw(`chrome.windows.getAll().then(async (ws) => {
      for (const w of ws) if (!${JSON.stringify(initialWindows)}.includes(w.id)) {
        await chrome.windows.update(w.id, { state: 'normal' }).catch(() => {})
        await chrome.windows.update(w.id, { state: 'minimized' }).catch(() => {})
      }
      return true
    })`).catch(() => {})
  }
  // Start a full routine the way the startup countdown does.
  const t0 = Date.now()
  await sw(`(async () => {
    const { schedule } = await chrome.storage.local.get('schedule')
    await chrome.storage.local.set({ schedule: { ...(schedule || {}), pendingStartupAt: Date.now() } })
    await chrome.alarms.create('startup', { when: Date.now() + 50 })
    return true
  })()`)

  // Stop, the way the popup's button sends it.
  async function popupStop() {
    const id = await sw('chrome.runtime.id')
    const made = await send('Target.createTarget', { url: `chrome-extension://${id}/popup.html` })
    const targetId = made.result?.targetId
    const att = await send('Target.attachToTarget', { targetId, flatten: true })
    if (process.env.REL_VERBOSE) console.log('  popup target', JSON.stringify(made), JSON.stringify(att).slice(0, 200))
    // Sent without waiting for the answer: the popup closes itself when the
    // run it shows ends, and its answer goes with it.
    let sent = false
    for (let i = 0; i < 30 && !sent; i++) {
      const r = await send('Runtime.evaluate', { returnByValue: true, expression:
        `!!(globalThis.chrome && chrome.runtime && chrome.runtime.sendMessage) && (chrome.runtime.sendMessage({ type: 'stop' }).catch(() => {}), true)` }, att.result?.sessionId)
      sent = r.result?.result?.value === true
      if (!sent) await sleep(100)
    }
    void send('Target.closeTarget', { targetId })
    return sent
  }

  let job = null
  let started = false
  const windowStates = new Set()
  const stateLog = []
  let stopAt = 0
  let stoppedAt = 0
  let tabsAtStop = 0
  const windowsAfterStop = new Set()
  for (let i = 0; i < 720; i++) { // 6 min
    await sleep(500)
    job = await sw(`chrome.storage.local.get('job').then((g) => g.job || null)`).catch(() => job)
    const wins = await sw(`chrome.windows.getAll().then((ws) => ws.map((w) => w.id + ':' + w.state))`).catch(() => [])
    for (const w of wins) {
      if (initialWindows.includes(Number(w.split(':')[0]))) continue
      const st = w.split(':')[1]
      if (!windowStates.has(st)) stateLog.push(`${((Date.now() - t0) / 1000).toFixed(1)}s ${st}`)
      windowStates.add(st)
    }
    if (job) started = true
    if (mode === 'stop') {
      if (!stopAt && job?.current === 'keepEarning' && /register/.test(job.status || '')) {
        tabsAtStop = (await sw(`chrome.tabs.query({}).then((ts) => ts.filter((t) => /rwid=ke/.test(t.url || t.pendingUrl || '')).length)`)) || 0
        stopAt = Date.now()
        const reply = await popupStop()
        console.log(`  stop pressed at ${((stopAt - t0) / 1000).toFixed(1)}s with ${tabsAtStop} keep-earning tabs open (sent: ${reply})`)
      }
      if (stopAt && !job && !stoppedAt) stoppedAt = Date.now()
      if (stopAt && Date.now() - stopAt > 1500) {
        // A window with a web page in it, other than the person's own.
        const webWindows = await sw(`chrome.windows.getAll({ populate: true }).then((ws) => ws.filter((w) => !${JSON.stringify(initialWindows)}.includes(w.id) &&
          w.tabs.some((t) => /^https?:/.test(t.pendingUrl || t.url || ''))).map((w) => w.id))`).catch(() => [])
        for (const id of webWindows) windowsAfterStop.add(id)
      }
      if (stoppedAt && Date.now() - stoppedAt > 8000) break // watch for anything reopening
      if (!stopAt && started && !job) break // finished before Stop could be pressed
      continue
    }
    if (started && !job) break
    if (i % 20 === 0) console.log(`  ${mode} ${Math.round((Date.now() - t0) / 1000)}s ${job?.status ?? (started ? 'done' : 'waiting')}`)
  }
  const total = (Date.now() - t0) / 1000
  await sleep(500)
  const entries = (await sw(`chrome.storage.local.get('log').then((g) => g.log || [])`)) || []
  const stats = await sw(`chrome.storage.local.get('stats').then((g) => g.stats || null)`)
  const windows = await sw(`chrome.windows.getAll({ populate: true }).then((ws) => ws.map((w) => ({ id: w.id, tabs: w.tabs.map((t) => t.url) })))`)
  ws.close()
  proc.kill('SIGTERM')
  await new Promise((r) => { proc.once('exit', r); setTimeout(r, 5000) })

  // ---- verdicts -----------------------------------------------------------
  const startedAt = entries.find((e) => e.text.startsWith('Started'))?.at ?? t0
  const lines = entries.map((e) => `${String((Math.round((e.at - startedAt) / 100) / 10).toFixed(1)).padStart(6)}s ${e.level.padEnd(5)} ${e.text}`)
  console.log(`\n=== ${mode} run (${ext}) ===`)
  console.log(lines.join('\n'))
  const readLine = entries.find((e) => /^Read stats: /.test(e.text))?.text ?? ''
  const rewardsProbes = seen.probes.filter((p) => p.kind === 'dashboard' || p.kind === 'earn')
  const hiddenShare = rewardsProbes.length ? rewardsProbes.filter((p) => p.vis === 'hidden').length / rewardsProbes.length : 0
  // Timer throttling seen by the fake pages: 250 ms ticks per second while hidden.
  const tickRates = rewardsProbes.filter((p) => p.vis === 'hidden' && p.ms > 3000).map((p) => (p.ticks / p.ms) * 1000)
  const tickRate = tickRates.length ? tickRates.reduce((a, b) => a + b, 0) / tickRates.length : null
  const leftovers = windows.filter((w) => !initialWindows.includes(w.id) || w.tabs.some((u) => /bing\.com/.test(u)))
  const nonNull = (v) => v != null && v !== ''
  const checks = mode === 'stop' ? {
    'stop pressed while keep-earning tabs were open': stopAt > 0 && tabsAtStop > 0,
    'run ended within 3 s': stoppedAt > 0 && stoppedAt - stopAt <= 3000,
    'log says Stopped': entries.some((e) => e.text === 'Stopped.'),
    'nothing reopened after the stop': windowsAfterStop.size === 0,
    'routine window and tabs closed': leftovers.length === 0,
  } : {
    finished: entries.some((e) => /^Finished in/.test(e.text)) && !job,
    'read: points, search pair, daily set, keep earning': /12,345 points/.test(readLine) && /search 15\/60/.test(readLine) && /daily set /.test(readLine) && /3 of 4 activities open/.test(readLine),
    'read: every streak and card': !!stats && ['availablePoints', 'dailyStreak', 'membership', 'stampBonus', 'searchPoints'].every((k) => nonNull(stats[k])) &&
      Object.values(stats.activities || {}).every(nonNull) && stats.keepEarning != null,
    'claimed 150': state.claimed === 150 && entries.some((e) => /Claim points: claimed 150 points/.test(e.text)),
    'daily set opened': ['ds1', 'ds2', 'ds3'].every((id) => seen.visits.includes(id)),
    'keep earning opened (unfinished only)': ['ke1', 'ke2', 'ke3'].every((id) => seen.visits.includes(id)) && !seen.visits.includes('ke4'),
    'image sent': state.visual,
    'no step failed': !entries.some((e) => e.level === 'error'),
    'routine window and tabs closed': leftovers.length === 0,
  }
  if (mode === 'stop') console.log(`run ended ${((stoppedAt - stopAt) / 1000).toFixed(1)}s after Stop`)
  if (mode === 'hidden') {
    checks['pages ran hidden'] = hiddenShare >= 0.8
    checks['routine window minimized'] = windowStates.has('minimized')
  }
  const ok = Object.values(checks).every(Boolean)
  const stepTimes = {}
  for (const e of entries) {
    const m = e.text.match(/^(Read stats|Claim points|Daily set|Keep earning|Image search|Web searches?)[^:]*:/)
    if (m && !(m[1] in stepTimes)) stepTimes[m[1]] = Math.round((e.at - startedAt) / 100) / 10
  }
  console.log('fake pages served:', seen.pages.join(' '), '| activities visited:', seen.visits.join(' '))
  console.log(`rewards pages hidden: ${Math.round(hiddenShare * 100)}% of ${rewardsProbes.length} probes` +
    (tickRate != null ? `; page timer ticks while hidden: ${tickRate.toFixed(1)}/s (4/s unthrottled)` : '') +
    `; flyout opened ${seen.probes.filter((p) => p.what === 'flyout-open').length}x; bare clicks ignored ${seen.probes.filter((p) => p.what === 'bare-click-ignored').length}; ` +
    `disclosure presses blocked by the flyout ${seen.probes.filter((p) => p.what === 'disclosure-blocked-by-flyout').length}`)
  console.log('step finished at (s):', JSON.stringify(stepTimes))
  if (process.env.REL_VERBOSE) {
    console.log('routine window states:', stateLog.join(', '))
    console.log('probes:', rewardsProbes.map((p) => `${((p.at - t0) / 1000).toFixed(1)}s ${p.kind}/${p.what}/${p.vis}`).join(' | '))
  }
  for (const [name, pass] of Object.entries(checks)) console.log(`  ${pass ? 'ok  ' : 'FAIL'} ${name}`)
  if (leftovers.length) console.log('  left open:', JSON.stringify(leftovers))
  console.log(`TOTAL ${mode} ${total.toFixed(1)}s`)
  console.log(`REL-REWARDS ${mode} ${ok ? 'OK' : 'FAILED'}`)
  return ok
}

const modes = which === 'all' ? ['normal', 'hidden', 'stop'] : which === 'both' ? ['normal', 'hidden'] : [which]
let allOk = true
for (const mode of modes) allOk = (await run(mode)) && allOk
process.exit(allOk ? 0 : 1)
