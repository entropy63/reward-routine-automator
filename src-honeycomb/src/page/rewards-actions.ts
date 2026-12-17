// @ts-nocheck
// Page-side Rewards actions: opening a section's tiles and claiming points.
// Injected with executeScript({ func }); each function is self-contained.
// Matching rules follow Gingerbread's live-tuned versions.
//
// Each function is ONE step of its routine: the service worker calls it again
// until it answers `done`, waiting `wait` ms in between. The waits used to be
// setTimeout chains inside the page, which Chrome throttles once the page is
// hidden (the routine's window is usually covered by the user's own windows).
// State between calls lives on window.__honeycomb in the extension's
// isolated world, keyed by the caller's run id.

// ---------------------------------------------------------------------------
// Opens up to `maxOpen` unfinished tiles of the section whose heading matches
// one of `names`. Answers `opened`: the number opened, 0 when nothing was
// left, or -1 when the section never appeared (the caller then tries the
// other Rewards page). `skipSpent` also skips "reward up only" tiles. Tiles
// open in new tabs; the worker collects and closes them.
export interface TilesStepReply {
  done: boolean
  opened: number // -1 = section not found, 0 = nothing to open, else clicked so far
  wait: number // ms the caller waits before the next call (or before moving on, when done)
  hidden: boolean
  blind: boolean // nothing looked unfinished; the daily set clicked a few anyway
}

export function openTilesStep(runId: string, names: string[], maxOpen: number, skipSpent: boolean, timeoutMs: number): TilesStepReply {
  const store = window.__honeycomb || (window.__honeycomb = {})
  let st = store.tiles
  if (!st || st.id !== runId) {
    st = store.tiles = { id: runId, startedAt: Date.now(), attempts: 0, expanded: false, queue: null, next: 0, opened: 0, blind: false }
  }
  const hidden = document.visibilityState === 'hidden'
  const reply = (done, opened, wait) => ({ done, opened, wait, hidden, blind: st.blind })
  // How long the section may take to show up (Gingerbread: 20 retries of
  // 500 ms), and the step's overall cap.
  const FIND_ATTEMPTS = 20
  const deadline = st.startedAt + (Number(timeoutMs) || 30000)
  const RETRY_MS = 500
  const CLICK_GAP_MS = 900
  // When nothing looks unfinished, the daily set still opens a few tiles:
  // the "completed" test is only a heuristic (Gingerbread's blind limit).
  const BLIND_LIMIT = 3
  const wanted = names.map((n) => String(n).toLowerCase())
  const limit = Math.min(Number(maxOpen) > 0 ? Number(maxOpen) : 20, 20)
  const textOf = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()

  // The clicking phase: one tile per call, CLICK_GAP_MS apart.
  function clickNext() {
    const el = st.queue[st.next++]
    try {
      // An activity must open in its own tab, never replace this page.
      if (el.tagName === 'A' && el.target !== '_blank') { el.target = '_blank'; el.rel = 'noopener' }
      el.click()
      st.opened++
    } catch (e) { /* counted as not opened */ }
    if (st.next >= st.queue.length) return reply(true, st.opened, 400)
    return reply(false, st.opened, CLICK_GAP_MS)
  }
  if (st.queue) return clickNext()

  function heading() {
    const hs = Array.from(document.querySelectorAll('h1, h2, h3, h4, [role="heading"]'))
    return hs.find((h) => wanted.includes(textOf(h))) || hs.find((h) => wanted.some((n) => textOf(h).startsWith(n))) ||
      hs.find((h) => wanted.some((n) => textOf(h).includes(n))) || null
  }
  function candidatesIn(scope) {
    const all = Array.from(scope.querySelectorAll('a[href], button, div[role="button"], [role="link"]'))
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el)))
  }
  function scopeOf(h) {
    const disclosure = h.closest('.react-aria-Disclosure')
    const panel = disclosure && disclosure.querySelector('.react-aria-DisclosurePanel')
    if (panel) return { scope: panel, panelId: panel.id, disclosure }
    let node = h.parentElement
    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      if (candidatesIn(node).filter((el) => !el.contains(h) && !h.contains(el)).length >= 2) return { scope: node, panelId: '', disclosure: null }
    }
    return null
  }
  // Not there (yet): retry, up to FIND_ATTEMPTS polls or the deadline.
  const retry = () => (++st.attempts >= FIND_ATTEMPTS || Date.now() >= deadline ? reply(true, -1, 0) : reply(false, 0, RETRY_MS))

  if (Date.now() >= deadline) return reply(true, -1, 0)
  const h = heading()
  const found = h && scopeOf(h)
  if (!found) return retry()
  const candidates = candidatesIn(found.scope)
  if (!candidates.length) {
    // A collapsed section renders no tiles at all. Only touched when the
    // page itself says it is shut, and only once.
    const toggle = !st.expanded && found.disclosure && found.disclosure.querySelector('[aria-expanded="false"]')
    if (toggle) { st.expanded = true; toggle.click() }
    return retry()
  }
  const tiles = candidates.filter((el) => {
    const body = textOf(el)
    const aria = (el.getAttribute('aria-label') || '').toLowerCase()
    const href = (el.getAttribute('href') || '').toLowerCase()
    const chrome = (found.panelId && el.getAttribute('aria-controls') === found.panelId) || el.contains(h) ||
      h.contains(el) || wanted.some((n) => aria.includes(n))
    const meta = body.includes('expires in') || (el.tagName === 'BUTTON' && wanted.some((n) => body.includes(n)))
    const creator = href.includes('bing.com/images/create') || body.includes('image creator') || body.includes('create and download')
    const disabled = el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled')
    // Links that go nowhere useful (empty, "#") or leave the web
    // (microsoft-edge:// opens an app prompt) are not activities.
    const raw = el.getAttribute('href')
    let badLink = false
    if (raw != null) {
      try { badLink = !raw.trim() || raw.trim() === '#' || !/^https?:$/.test(new URL(raw, location.href).protocol) } catch (e) { badLink = true }
    }
    return !chrome && !meta && !creator && !disabled && !badLink
  })
  const markers = skipSpent ? ['completed', 'reward up only'] : ['completed']
  const open = tiles.filter((el) => !markers.some((m) => textOf(el).includes(m)))
  let toClick = open.slice(0, limit)
  if (!open.length) {
    if (skipSpent || !tiles.length) return reply(true, 0, 0)
    st.blind = true
    toClick = tiles.slice(0, Math.min(limit, BLIND_LIMIT))
  }
  st.queue = toClick
  st.next = 0
  // The first tile is clicked right away, the rest one per call.
  return clickNext()
}

// ---------------------------------------------------------------------------
// Claims pending points from the dashboard's "Ready to claim" card. The tile
// opens a react-aria side panel (section[role="dialog"]) whose claim card is
// one big button. Gingerbread's phases, one poll per call:
//   tile    wait up to 10 s for the tile; none means nothing is pending
//   panel   press the tile, re-press every 1.5 s only while the page shows
//           nothing open, give up after 10 s
//   button  wait up to 3 s for an enabled claim button, then press it once
//   outcome watch the whole page for the verdict until the deadline
// Answers `result` once done:
//   { outcome: 'claimed' | 'nothing' | 'failed' | 'unknown', points?, reason? }
export interface ClaimResult { outcome: 'claimed' | 'nothing' | 'failed' | 'unknown'; points?: number | null; reason?: string }
export interface ClaimStepReply { done: boolean; result: ClaimResult | null; phase: string; hidden: boolean; wait: number }

export function claimStep(runId: string, timeoutMs: number): ClaimStepReply {
  const store = window.__honeycomb || (window.__honeycomb = {})
  let st = store.claim
  if (!st || st.id !== runId) {
    const now = Date.now()
    st = store.claim = { id: runId, startedAt: now, deadline: now + (Number(timeoutMs) || 30000), phase: 'tile', phaseAt: now, lastPress: 0, points: null, dialog: null }
  }
  const TILE_WAIT_MS = 10000
  const PANEL_WAIT_MS = 10000
  const BUTTON_WAIT_MS = 3000
  const REPRESS_MS = 1500
  const hidden = document.visibilityState === 'hidden'
  const finish = (result) => ({ done: true, result, phase: st.phase, hidden, wait: 0 })
  const pending = () => ({ done: false, result: null, phase: st.phase, hidden, wait: 500 })
  const textOf = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()

  // Press the way a real mouse does (see the stats reader): the live
  // dashboard ignores a bare element.click() on its react-aria controls.
  function press(el) {
    const r = el.getBoundingClientRect()
    const at = { bubbles: true, composed: true, cancelable: true, view: window, clientX: r.left + r.width / 2,
      clientY: r.top + r.height / 2, button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1, width: 1, height: 1, pressure: 0.5 }))
      el.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0, width: 1, height: 1, pressure: 0 }))
    }
    el.click()
  }
  // The tile is a <button>; the 2026-09 redesign renders cards as plain
  // cursor-pointer divs, searched second so the older markup keeps matching.
  function tile() {
    return Array.from(document.querySelectorAll('button')).find((el) => textOf(el).includes('ready to claim')) ||
      Array.from(document.querySelectorAll('div.cursor-pointer')).find((el) => textOf(el).includes('ready to claim')) || null
  }
  // A dialog that says "Claim points", else whatever dialog is open while
  // the tile says it is expanded (the panel's heading has changed before).
  function dialog(t) {
    const ds = Array.from(document.querySelectorAll('section[role="dialog"], [role="dialog"]'))
    return ds.find((el) => textOf(el).includes('claim points')) ||
      (t && t.getAttribute('aria-expanded') === 'true' && ds.length ? ds[0] : null) || null
  }
  const isDismiss = (el) => ['close', 'dismiss'].includes((el.getAttribute('aria-label') || '').trim().toLowerCase())
  const isDisabled = (el) => el.disabled === true || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled')
  // The panel's big <button> first, by its words, then by "claim" alone;
  // role="button" and cursor-pointer cards only after every real button,
  // because pressing a wrapper never reaches the button inside it.
  function claimButton(d) {
    const buttons = Array.from(d.querySelectorAll('button')).filter((el) => !isDismiss(el))
    const others = Array.from(d.querySelectorAll('[role="button"], div.cursor-pointer')).filter((el) => !isDismiss(el))
    return buttons.find((el) => textOf(el).includes('claim points')) || buttons.find((el) => /claim/.test(textOf(el))) ||
      others.find((el) => /claim/.test(textOf(el))) || null
  }
  // The pending points: the card's pageHeader number when it has one.
  function pointsIn(card) {
    const para = card.querySelector('p.text-pageHeader')
    const m = (para ? textOf(para) : textOf(card)).match(/\d[\d,]*/)
    return m ? Number(m[0].replace(/,/g, '')) : null
  }
  const enter = (phase) => { st.phase = phase; st.phaseAt = Date.now() }
  const waited = () => Date.now() - st.phaseAt

  try {
    if (st.phase === 'tile') {
      const t = tile()
      if (!t) return waited() >= TILE_WAIT_MS ? finish({ outcome: 'nothing' }) : pending() // no tile after hydration: nothing pending
      // The panel may already be open when we arrive; then the tile is left alone.
      const d = dialog(t)
      if (d) { st.dialog = d; enter('button') } else { press(t); st.lastPress = Date.now(); enter('panel'); return pending() }
    }
    if (st.phase === 'panel') {
      // Re-query each time: react-aria re-renders can replace the node.
      const t = tile()
      const d = dialog(t)
      if (d) { st.dialog = d; enter('button') } else {
        if (waited() >= PANEL_WAIT_MS) return finish({ outcome: 'failed', reason: 'the claim panel did not open' })
        // A press can be lost to a not-yet-hydrated tree; re-press, but only
        // while nothing is open: re-pressing an opening panel shuts it.
        const nothingOpen = !document.querySelector('[role="dialog"]') && (!t || t.getAttribute('aria-expanded') !== 'true')
        if (t && nothingOpen && Date.now() - st.lastPress >= REPRESS_MS) { press(t); st.lastPress = Date.now() }
        return pending()
      }
    }
    if (st.phase === 'button') {
      const d = dialog(tile()) || st.dialog
      const b = d && d.isConnected !== false ? claimButton(d) : null
      if (b && !isDisabled(b)) {
        st.points = pointsIn(b)
        press(b)
        enter('outcome')
        return pending()
      }
      // A panel with nothing pending says so in words.
      if (d && textOf(d).includes('no points to claim')) return finish({ outcome: 'nothing' })
      return waited() >= BUTTON_WAIT_MS ? finish({ outcome: 'failed', reason: 'the claim button was not found in the panel' }) : pending()
    }
    // outcome: the verdict can render anywhere once the panel closes.
    // innerText, not textContent: the page's script payloads must not answer.
    const t = tile()
    const live = dialog(t)
    const panel = live ? textOf(live) : ''
    const page = ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').toLowerCase()
    if (panel.includes('successfully claimed') || page.includes('successfully claimed')) return finish({ outcome: 'claimed', points: st.points })
    if (panel.includes('no points to claim') || page.includes('no points to claim')) return finish({ outcome: 'nothing' })
    if (panel.includes('error claiming') || page.includes('error claiming')) return finish({ outcome: 'failed', reason: 'Rewards showed a claim error' })
    // Panel and tile both gone: the tile only renders while points are
    // pending, so that is the page's own "done".
    if (!live && !t) return finish({ outcome: 'claimed', points: st.points })
    if (Date.now() >= st.deadline) return finish({ outcome: 'unknown', points: st.points, reason: 'no confirmation seen' })
    return pending()
  } catch (e) {
    return Date.now() >= st.deadline ? finish({ outcome: 'failed', reason: String((e && e.message) || e) }) : pending()
  }
}
