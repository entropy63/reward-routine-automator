// Hidden-tab check: searches keep a person's typing pace in a hidden tab under
// Chrome's real background throttling.
//
// Playwright cannot run this check: it turns on focus emulation for every
// page it attaches to, and Chrome counts that as a capture that keeps the tab
// visible. So this check starts Chrome itself and talks to it over the
// DevTools protocol (Node's WebSocket), attaching only to the extension's
// worker and one extension page. The fake Bing is a local HTTPS server that
// Chrome reaches through --host-resolver-rules (self-signed certificate,
// --ignore-certificate-errors).
//  - None of Playwright's anti-throttling switches, and Chrome's intensive
//    wake-up throttling (chained page timers woken once a minute) starts
//    after 10 s hidden instead of 5 minutes
//    (--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/10).
//  - Right after the first search, another tab is opened and selected in the
//    routine's window, so the work tab is hidden for every typed search (the
//    check re-selects it if anything brings the work tab forward).
//  - The fake Bing page runs a chained 50 ms timer (the shape of an in-page
//    typing loop) and reports its longest gap, to show the throttling.
// Passes when every search after the first is typed into the hidden page at
// a person's pace and none needed the address-bar fallback.
//   node browser-checks/search-hidden.mjs [searches=6] [pause seconds=2]
// With a pause over 10 s each results page has been hidden past the grace
// period before its search is typed, so it runs under intensive throttling.
import { spawn, execFileSync } from 'node:child_process'
import { createServer } from 'node:https'
import { fileURLToPath } from 'node:url'
import { mkdirSync, readFileSync, rmSync } from 'node:fs'
const ext = process.env.HONEYCOMB_DIST || fileURLToPath(new URL('../dist', import.meta.url))
const out = process.env.HONEYCOMB_OUT || '/tmp/pw'
const dir = `${out}/hidden-${Date.now()}`
mkdirSync(dir, { recursive: true })
const N = Number(process.argv[2] || 6)
const PAUSE_MS = Math.round(Number(process.argv[3] || 2) * 1000)
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// ---- the fake Bing ----------------------------------------------------------
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=www.bing.com',
  '-keyout', `${dir}/key.pem`, '-out', `${dir}/cert.pem`], { stdio: 'ignore' })
const bing = `<!doctype html><html><head><title>Bing</title></head><body>
<form id="sb_form" action="/search"><textarea id="sb_form_q" name="q"></textarea><input id="sb_form_go" type="submit"></form>
<script>
let last = performance.now(), maxGap = 0, ticks = 0
;(function tick() { const now = performance.now(); maxGap = Math.max(maxGap, now - last); last = now; ticks++; setTimeout(tick, 50) })()
let first = true
document.addEventListener('keydown', () => { if (first) { first = false; navigator.sendBeacon('/__key?vis=' + document.visibilityState) } }, true)
addEventListener('pagehide', () => navigator.sendBeacon('/__probe?gap=' + Math.round(Math.max(maxGap, performance.now() - last)) +
  '&ticks=' + ticks + '&vis=' + document.visibilityState + '&age=' + Math.round(performance.now())))
</script></body></html>`
const topics = ['how to fold a fitted sheet', 'best hiking boots for wide feet', 'difference between jam and jelly',
  'things to do in copenhagen', 'how do glaciers form quickly', 'easy banana bread recipe']
const events = []
const server = createServer({ key: readFileSync(`${dir}/key.pem`), cert: readFileSync(`${dir}/cert.pem`) }, (req, res) => {
  const url = new URL(req.url, `https://${req.headers.host}`)
  const p = url.searchParams
  const send = (status, type, body) => { res.writeHead(status, type ? { 'content-type': type } : {}); res.end(body) }
  req.resume()
  if (url.hostname === 'api.bing.com') {
    const t = topics[Math.floor(Math.random() * topics.length)]
    return send(200, 'application/json', JSON.stringify(['x', [`${t} ${Math.random().toString(36).slice(2, 6)}`]]))
  }
  if (url.hostname !== 'www.bing.com') return send(404, 'text/plain', 'not here')
  if (url.pathname === '/__key') { events.push({ t: Date.now(), kind: 'key', vis: p.get('vis') }); return send(204) }
  if (url.pathname === '/__probe') {
    events.push({ t: Date.now(), kind: 'probe', gap: Number(p.get('gap')), ticks: Number(p.get('ticks')), vis: p.get('vis'), age: Number(p.get('age')) })
    return send(204)
  }
  if (url.pathname === '/__cover') return send(200, 'text/html', '<!doctype html><title>cover</title><p>the user\'s own tab</p>')
  if (url.pathname === '/favicon.ico') return send(404, 'text/plain', '')
  if (url.pathname === '/search') events.push({ t: Date.now(), kind: 'search', q: p.get('q'), viaUrl: p.has('form') })
  return send(200, 'text/html', bing)
})
await new Promise((r) => server.listen(0, '127.0.0.1', r))
const port = server.address().port

// ---- Chrome, without Playwright -------------------------------------------
const chrome = spawn(process.env.CHROME_PATH || '/usr/bin/google-chrome', [
  '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}/profile`,
  '--no-first-run', '--no-default-browser-check', '--disable-default-apps', '--disable-sync', '--disable-background-networking',
  '--disable-component-update', '--password-store=basic', '--use-mock-keychain', '--disable-search-engine-choice-screen',
  '--no-proxy-server', '--ignore-certificate-errors',
  `--host-resolver-rules=MAP www.bing.com 127.0.0.1:${port}, MAP api.bing.com 127.0.0.1:${port}, MAP rewards.bing.com 127.0.0.1:${port}, MAP * ~NOTFOUND`,
  `--disable-extensions-except=${ext}`, `--load-extension=${ext}`,
  '--disable-features=DisableLoadExtensionCommandLineSwitch',
  '--enable-features=IntensiveWakeUpThrottling:grace_period_seconds/10',
  '--no-sandbox', 'about:blank',
], { stdio: ['ignore', 'ignore', 'pipe'] })
const wsUrl = await new Promise((resolve, reject) => {
  let text = ''
  const timer = setTimeout(() => reject(new Error('Chrome did not open DevTools')), 30000)
  chrome.stderr.on('data', (d) => {
    text += d
    const m = /DevTools listening on (ws:\/\/\S+)/.exec(text)
    if (m) { clearTimeout(timer); resolve(m[1]) }
  })
  chrome.on('exit', (code) => reject(new Error(`Chrome exited (${code}): ${text.slice(-500)}`)))
})
const ws = new WebSocket(wsUrl)
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j })
let seq = 0
const pending = new Map()
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data)
  if (msg.id && pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id)
    pending.delete(msg.id)
    msg.error ? reject(new Error(msg.error.message)) : resolve(msg.result)
  }
}
const cdp = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  const id = ++seq
  pending.set(id, { resolve, reject })
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }))
})
const attach = async (match) => {
  for (let i = 0; i < 100; i++) {
    const { targetInfos } = await cdp('Target.getTargets')
    const t = targetInfos.find(match)
    if (t) return { target: t, session: (await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId }
    await sleep(200)
  }
  throw new Error('target not found')
}
const evaluate = async (session, fn, arg) => {
  const r = await cdp('Runtime.evaluate', { expression: `(${fn})(${JSON.stringify(arg ?? null)})`, awaitPromise: true, returnByValue: true }, session)
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text)
  return r.result.value
}

let code = 1
try {
  // The extension's worker: Chrome runs a component extension's worker too.
  let sw = null
  for (let i = 0; i < 100 && !sw; i++) {
    const { targetInfos } = await cdp('Target.getTargets')
    for (const t of targetInfos.filter((x) => x.type === 'service_worker' && x.url.startsWith('chrome-extension://'))) {
      const session = (await cdp('Target.attachToTarget', { targetId: t.targetId, flatten: true })).sessionId
      if (await evaluate(session, () => typeof chrome !== 'undefined' && !!chrome.storage && !!chrome.scripting).catch(() => false)) {
        sw = { target: t, session }
        break
      }
      await cdp('Target.detachFromTarget', { sessionId: session }).catch(() => {})
    }
    if (!sw) await sleep(200)
  }
  if (!sw) throw new Error('the extension worker did not start')
  const id = new URL(sw.target.url).host
  const inSw = (fn, arg) => evaluate(sw.session, fn, arg)
  await inSw(({ n, ms }) => chrome.storage.sync.set({ settings: { searchMode: 'fixed', searchCount: n, minDelaySec: ms / 1000, maxDelaySec: ms / 1000, querySources: ['bingSuggest'] } }), { n: N, ms: PAUSE_MS })
  // Commands come from the extension's own pages, so start the run from one.
  await cdp('Target.createTarget', { url: `chrome-extension://${id}/popup.html`, newWindow: true })
  const popup = await attach((t) => t.type === 'page' && t.url.startsWith(`chrome-extension://${id}/popup.html`))
  await sleep(500)
  const started = Date.now()
  console.log('start', await evaluate(popup.session, () => chrome.runtime.sendMessage({ type: 'runSteps', steps: ['search'] })))
  while (!events.some((e) => e.kind === 'search') && Date.now() - started < 60000) await sleep(100)
  const cover = await inSw(async () => {
    const windowId = (await chrome.storage.session.get('workspace')).workspace?.windowId
    const tab = await chrome.tabs.create({ windowId, url: 'https://www.bing.com/__cover', active: true })
    return { windowId, tabId: tab.id }
  })
  console.log('the work tab is hidden behind tab', cover.tabId, 'in the routine window', cover.windowId)
  let reselected = 0
  while ((await inSw(async () => !!(await chrome.storage.local.get('job')).job)) && Date.now() - started < 10 * 60000) {
    const active = await inSw((c) => chrome.tabs.query({ windowId: c.windowId, active: true }).then((t) => t[0]?.id ?? null).catch(() => null), cover)
    if (active != null && active !== cover.tabId) {
      reselected++
      await inSw((c) => chrome.tabs.update(c.tabId, { active: true }).then(() => true).catch(() => false), cover)
    }
    await sleep(300)
  }
  await sleep(500)
  const log = (await inSw(async () => (await chrome.storage.local.get('log')).log.map((e) => e.level + ' ' + e.text))).slice(1)
  console.log(log.join('\n'))

  const rows = []
  let key = null
  for (const e of events) {
    if (e.kind === 'key') key = e
    else if (e.kind === 'probe') { if (rows.length) rows.at(-1).probe = e }
    else if (e.kind === 'search') {
      rows.push({ q: e.q, viaUrl: e.viaUrl, typingMs: key ? e.t - key.t : null, vis: key?.vis ?? null })
      key = null
    }
  }
  rows.forEach((r, i) => {
    const perKey = r.typingMs != null ? Math.round(r.typingMs / r.q.length) : null
    console.log(`  search ${i + 1}: ${r.viaUrl ? 'results URL' : 'typed      '}${r.typingMs != null ? ` ${String(r.typingMs).padStart(6)} ms, ${r.q.length} chars, ${perKey} ms a key, page ${r.vis}` : ''}` +
      `${r.probe ? `; that page's chained timer: longest gap ${r.probe.gap} ms in ${Math.round(r.probe.age / 1000)} s (${r.probe.vis})` : ''}`)
  })
  const typed = rows.filter((r) => !r.viaUrl)
  const gaps = rows.map((r) => r.probe?.gap ?? 0)
  console.log(`typed searches: ${typed.length}; longest chained-timer gap: ${Math.max(0, ...gaps)} ms; work tab re-hidden ${reselected} times; ${Math.round((Date.now() - started) / 1000)} s in all`)

  const results = []
  const check = (name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? ': ' + detail : ''}`) }
  const note = log.find((l) => l.includes('Web searches:')) || ''
  check(`all ${N} searches went out`, rows.length === N && note.includes(`${N} searches`), note)
  check('every search after the first was typed (no address-bar fallback)', typed.length === N - 1 && !/typing failed/.test(note), note)
  check('the typed searches ran in a hidden page', typed.length > 0 && typed.every((r) => r.vis === 'hidden'), typed.map((r) => r.vis).join(','))
  check('at a person\'s pace (under 350 ms a key on average)', typed.length > 0 && typed.every((r) => r.typingMs != null && r.typingMs / r.q.length < 350),
    typed.map((r) => (r.typingMs != null ? Math.round(r.typingMs / r.q.length) : 'n/a')).join(', ') + ' ms a key')
  check('the page really was throttled (a chained timer waited 900 ms or more)', gaps.some((g) => g >= 900), `${Math.max(0, ...gaps)} ms`)
  code = results.every(Boolean) ? 0 : 1
  console.log(code === 0 ? 'HIDDEN SEARCH OK' : 'HIDDEN SEARCH FAILED')
} finally {
  ws.close()
  chrome.kill('SIGKILL')
  server.close()
  server.closeAllConnections?.()
  await sleep(300)
  rmSync(`${dir}/profile`, { recursive: true, force: true })
}
process.exit(code)
