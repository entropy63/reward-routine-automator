// @ts-nocheck
// Page-side stats reader, injected with chrome.scripting.executeScript({ func }).
// The function is serialized with toString(), so it must stay fully
// self-contained: no imports and no references to anything outside its body.
// The selectors and shapes come from Gingerbread's reader, which was tuned
// against live Rewards captures (dashboard redesign of 2026-09); the logic is
// the same, the plumbing is smaller.
//
// One call is ONE poll: it presses what still needs pressing, reads the page
// and says whether the read is complete. The service worker calls it again
// every 500 ms until `done`. The polling used to live in the page as a
// setTimeout chain, but the routine's window is usually covered by the
// user's own windows, Chrome then marks the page hidden and throttles its
// timers (to once a second, after five minutes to about once a minute), and
// late reads stalled past their deadlines. The worker's timers are not
// throttled, and a call into the page runs at once even when it is hidden.
//
// What must survive between calls (press times, when the read started) lives
// on window.__honeycomb.stats in the extension's isolated world, keyed by
// the caller's run id: a new id starts a fresh read, a navigation starts a
// fresh world.
//
// mode: "cards"   dashboard (balance, claim, streak cards, search flyout)
//       "streaks" Earn page (streak cards, keep-earning counts, search flyout)
//       "search"  only the search-points pair

export interface StatsStepReply {
  done: boolean // stop polling: complete, or the read's own deadline passed
  complete: boolean // every value this mode waits for answered in time
  stats: import('../shared/storage.ts').RawStats
  hidden: boolean // document.visibilityState was "hidden" during this poll
  presses: number // presses on the Today's points card so far
  flyoutOpened: boolean // the card ever reported itself expanded
}

export function readStatsStep(runId: string, timeoutMs: number, mode: 'cards' | 'streaks' | 'search'): StatsStepReply {
  const store = window.__honeycomb || (window.__honeycomb = {})
  let st = store.stats
  if (!st || st.id !== runId) {
    const now = Date.now()
    st = store.stats = {
      id: runId,
      startedAt: now,
      deadline: now + Math.max(1000, Number(timeoutMs) || 20000),
      clicked: { streaks: 0, ke: 0, points: 0 },
      othersAnsweredAt: 0,
      presses: 0,
      everExpanded: false,
    }
  }
  const startedAt = st.startedAt
  const deadline = st.deadline
  const clicked = st.clicked
  const textOf = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim()

  const empty = () => ({
    availablePoints: null, readyToClaim: null, dailyStreak: null, stampBonus: null,
    membership: null, searchPoints: null,
    activities: { bingSearch: null, dailySet: null, bingApp: null, visualSearch: null },
    keepEarning: null,
  })

  // A press the way a real mouse delivers it: react-aria ignores a bare
  // element.click() on the live page, and a zero-sized pointer reads as a
  // screen-reader tap. The trailing click keeps click-only handlers working.
  function press(el) {
    const r = el.getBoundingClientRect()
    const at = {
      bubbles: true, composed: true, cancelable: true, view: window,
      clientX: r.left + r.width / 2, clientY: r.top + r.height / 2,
      button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true,
    }
    if (typeof PointerEvent === 'function') {
      el.dispatchEvent(new PointerEvent('pointerdown', { ...at, buttons: 1, width: 1, height: 1, pressure: 0.5 }))
      el.dispatchEvent(new PointerEvent('pointerup', { ...at, buttons: 0, width: 1, height: 1, pressure: 0 }))
    }
    el.click()
  }

  // ---- top cards -------------------------------------------------------
  function findCard(label) {
    const hit = Array.from(document.querySelectorAll('p.text-labelControl'))
      .find((el) => textOf(el).toLowerCase() === label)
    return hit ? hit.closest('a, button') : null
  }
  function cardValue(label) {
    const card = findCard(label)
    const p = card && card.querySelector('p.text-pageHeader')
    return p ? textOf(p) : null
  }
  function medals() {
    return Array.from(document.querySelectorAll('img[alt]')).filter((el) => /member/i.test(el.getAttribute('alt') || ''))
  }
  // Redesigned header: a bare comma-grouped balance right before the medal.
  function headerBalance() {
    for (const medal of medals()) {
      const sib = medal.previousElementSibling
      if (sib && /^\s*\d{1,3}(,\d{3})+\s*$|^\s*\d{3,7}\s*$/.test(textOf(sib))) return textOf(sib)
    }
    return null
  }
  function membership() {
    for (const medal of medals()) {
      const alt = (medal.getAttribute('alt') || '').trim()
      if (alt) return alt
    }
    return null
  }
  function stampStars() {
    const callout = Array.from(document.querySelectorAll('p')).find((el) => /earn \d+ stamps/i.test(textOf(el)))
    if (!callout) return null
    const card = callout.closest('button, div.cursor-pointer') || callout.parentElement
    const grid = card && Array.from(card.querySelectorAll('div')).find((el) => String(el.className).includes('grid-cols-6'))
    if (!grid || !grid.children.length) return null
    const cells = Array.from(grid.children)
    return cells.filter((el) => String(el.className).includes('bg-bgCtrlBrandRest')).length + '/' + cells.length
  }
  function stampCard() {
    const card = findCard('stamp bonus')
    if (!card) return null
    const label = Array.from(card.querySelectorAll('p.text-labelControl')).find((el) => textOf(el).toLowerCase() === 'stamp bonus')
    const value = label && label.parentElement && Array.from(label.parentElement.querySelectorAll('p')).find((p) => p !== label && textOf(p))
    return value ? textOf(value) : null
  }

  // ---- search points (Today's points flyout) -----------------------------
  function pointsCard() {
    const label = Array.from(document.querySelectorAll('p.text-labelControl')).find((el) => /^today.?s points$/i.test(textOf(el)))
    return label ? label.closest('a, button') : null
  }
  function searchPoints() {
    const card = pointsCard()
    if (!card) return null
    const id = card.getAttribute('aria-controls')
    const panel = id ? document.getElementById(id) : null
    if (!panel) return null
    const pairs = Array.from(panel.querySelectorAll('span, p, div')).filter((el) => {
      const t = textOf(el)
      return /^\d+\s*\/\s*\d+$/.test(t) && Number(t.match(/\/\s*(\d+)/)[1]) >= 4
    })
    for (const el of pairs) {
      const label = el.previousElementSibling
      if (label && textOf(label)) {
        if (/search/i.test(textOf(label))) return textOf(el).replace(/\s+/g, '')
        continue
      }
      let row = el.parentElement
      for (let hops = 0; hops < 5 && row; hops++, row = row.parentElement) {
        if (/search/i.test(textOf(row))) return textOf(el).replace(/\s+/g, '')
      }
    }
    const bar = Array.from(panel.querySelectorAll('[role="progressbar"]')).find((el) => {
      const max = Number(el.getAttribute('aria-valuemax'))
      return (el.getAttribute('aria-label') || '').toLowerCase().includes('search') && max >= 4
    })
    if (bar) {
      const now = Number(bar.getAttribute('aria-valuenow'))
      const max = Number(bar.getAttribute('aria-valuemax'))
      if (Number.isFinite(now) && Number.isFinite(max)) return Math.round(now) + '/' + Math.round(max)
    }
    return null
  }

  // ---- streak cards ----------------------------------------------------
  function streakCard(pattern) {
    const title = Array.from(document.querySelectorAll('p.text-globalBody2Strong')).find((el) => pattern.test(textOf(el)))
    if (!title) return null
    let scope = title.parentElement
    for (let hops = 0; hops < 4 && scope && !scope.querySelector('.sr-only'); hops++) scope = scope.parentElement
    if (!scope || !scope.querySelector('.sr-only')) return null
    const dayLine = Array.from(scope.querySelectorAll('.sr-only')).map(textOf).find((l) => /day \d+ of \d+/i.test(l))
    const day = dayLine ? dayLine.match(/day \d+ of \d+/i)[0].replace(/\s+/g, ' ') : null
    let root = scope
    for (let hops = 0; hops < 6 && root && !(root.classList && root.classList.contains('cursor-pointer')); hops++) root = root.parentElement
    const cell = Array.from((root || scope).querySelectorAll('div, span, p')).find((el) => /^[a-z' -]+:\s*\d+\s*\/\s*\d+$/i.test(textOf(el)))
    const progress = cell ? (textOf(cell).match(/\d+\s*\/\s*\d+/) || [''])[0].replace(/\s+/g, '') || null : null
    if (day && progress) return day + ' · ' + progress
    return day || progress || null
  }
  function activityBar(name) {
    const wanted = name.toLowerCase()
    const bar = Array.from(document.querySelectorAll('[role="progressbar"]'))
      .find((el) => (el.getAttribute('aria-label') || '').trim().toLowerCase() === wanted)
    if (!bar) return null
    const scope = bar.closest('button') || bar
    const line = Array.from(scope.querySelectorAll('span')).find((el) => /^[a-z' -]+:\s*\d+\s*\/\s*\d+$/i.test(textOf(el)))
    if (line) return textOf(line).match(/\d+\s*\/\s*\d+/)[0].replace(/\s+/g, '')
    const now = bar.getAttribute('aria-valuenow')
    const max = bar.getAttribute('aria-valuemax')
    return now != null && max != null ? now + '/' + max : null
  }

  // ---- keep earning counts (same filters as the tile opener) -------------
  const KE_NAMES = ['keep earning', 'more activities', 'more ways to earn']
  function keHeading() {
    const hs = Array.from(document.querySelectorAll('h1, h2, h3, h4, [role="heading"]'))
    const t = (h) => textOf(h).toLowerCase()
    return hs.find((h) => KE_NAMES.includes(t(h))) || hs.find((h) => KE_NAMES.some((n) => t(h).startsWith(n))) ||
      hs.find((h) => KE_NAMES.some((n) => t(h).includes(n))) || null
  }
  function candidatesIn(scope) {
    const all = Array.from(scope.querySelectorAll('a[href], button, div[role="button"], [role="link"]'))
    return all.filter((el) => !all.some((o) => o !== el && o.contains(el)))
  }
  function keScope(heading) {
    const disclosure = heading.closest('.react-aria-Disclosure')
    const panel = disclosure && disclosure.querySelector('.react-aria-DisclosurePanel')
    if (panel) return { scope: panel, panelId: panel.id }
    let node = heading.parentElement
    for (let depth = 0; node && depth < 6; depth++, node = node.parentElement) {
      if (candidatesIn(node).filter((el) => !el.contains(heading) && !heading.contains(el)).length >= 2) return { scope: node, panelId: '' }
    }
    return null
  }
  function keepEarning() {
    const heading = keHeading()
    const found = heading && keScope(heading)
    if (!found) return null
    const candidates = candidatesIn(found.scope)
    if (!candidates.length) return null
    const tiles = candidates.filter((el) => {
      const body = textOf(el).toLowerCase()
      const aria = (el.getAttribute('aria-label') || '').toLowerCase()
      const href = (el.getAttribute('href') || '').toLowerCase()
      const chrome = (found.panelId && el.getAttribute('aria-controls') === found.panelId) || el.contains(heading) ||
        heading.contains(el) || KE_NAMES.some((n) => aria.includes(n))
      const meta = body.includes('expires in') || (el.tagName === 'BUTTON' && KE_NAMES.some((n) => body.includes(n)))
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
    const open = tiles.filter((el) => !['completed', 'reward up only'].some((m) => textOf(el).toLowerCase().includes(m))).length
    return { open, total: tiles.length }
  }

  // ---- expanding collapsed sections (disclosures first: the flyout is modal)
  function streakToggles() {
    return Array.from(document.querySelectorAll('button[aria-controls]')).filter((el) => {
      const label = el.getAttribute('aria-label') || textOf(el) || ''
      const panel = document.getElementById(el.getAttribute('aria-controls') || '')
      return label.toLowerCase().includes('streak') && !!panel && panel.classList.contains('react-aria-DisclosurePanel')
    })
  }
  function expandSections() {
    if (mode === 'search') return
    const streaks = streakToggles().find((el) => el.getAttribute('aria-expanded') === 'false')
    if (streaks && Date.now() - clicked.streaks > 1000) { clicked.streaks = Date.now(); press(streaks) }
    const heading = keHeading()
    const disclosure = heading && heading.closest('.react-aria-Disclosure')
    const toggle = disclosure && disclosure.querySelector('[aria-expanded="false"]')
    if (toggle && Date.now() - clicked.ke > 1000) { clicked.ke = Date.now(); press(toggle) }
  }
  // The flyout waits for the collapsed sections, because once it is open
  // they no longer open. On the Earn page their data can arrive after the
  // points card, so it waits up to SECTIONS_WAIT_MS for them to show up
  // (Gingerbread waited 1 s, which a page whose sections render 1 s after
  // the card loses: every streak value and the keep-earning counts).
  const SECTIONS_WAIT_MS = 3000
  function disclosuresSettled() {
    if (mode === 'search') return true
    const waited = Date.now() - startedAt > SECTIONS_WAIT_MS
    if (mode === 'streaks' && !clicked.ke && !keHeading() && !waited) return false
    if (clicked.streaks) return true
    const toggles = streakToggles()
    if (toggles.some((el) => el.getAttribute('aria-expanded') !== 'false')) return true
    if (toggles.length) return false
    return mode !== 'streaks' || waited
  }
  function expandPointsFlyout() {
    if (!disclosuresSettled()) return
    const card = pointsCard()
    if (!card || card.tagName !== 'BUTTON' || card.getAttribute('aria-expanded') !== 'false') return
    if (Date.now() - clicked.points < 1000) return
    clicked.points = Date.now()
    st.presses++
    press(card)
  }

  function readAll() {
    if (mode === 'search') return { ...empty(), searchPoints: searchPoints() }
    return {
      availablePoints: cardValue('available points') || headerBalance(),
      readyToClaim: cardValue('ready to claim'),
      dailyStreak: cardValue('daily streak'),
      membership: membership(),
      stampBonus: stampStars() || stampCard(),
      searchPoints: searchPoints(),
      activities: {
        bingSearch: streakCard(/bing search/i) || activityBar('bing'),
        dailySet: streakCard(/daily set/i) || activityBar('daily set'),
        bingApp: streakCard(/(bing|mobile) app/i) || activityBar('mobile app'),
        visualSearch: streakCard(/visual search/i) || activityBar('visual search'),
      },
      keepEarning: keepEarning(),
    }
  }

  function complete(s) {
    let flyoutAnswered = s.searchPoints != null
    if (!flyoutAnswered) {
      const card = pointsCard()
      const opened = card && card.getAttribute('aria-expanded') === 'true'
      // Never clicked (no card / not a button) or the click never landed:
      // stop waiting for it. An open flyout that is still streaming waits.
      if (!clicked.points || (!opened && Date.now() - clicked.points > 2500)) flyoutAnswered = true
    }
    if (mode === 'search') {
      if (s.searchPoints != null) return true
      // No points card after the page had time to hydrate: this page does
      // not carry it (the caller then tries the Earn page).
      if (!pointsCard()) return Date.now() - startedAt > 8000
      return !!clicked.points && flyoutAnswered
    }
    const cards = s.availablePoints != null && s.dailyStreak != null
    const streaks = Object.values(s.activities).every((v) => v != null)
    if (mode === 'cards') return cards && flyoutAnswered
    if (!streaks || !flyoutAnswered) return false
    if (s.keepEarning != null || !keHeading()) return true
    if (!st.othersAnsweredAt) st.othersAnsweredAt = Date.now()
    return Date.now() - st.othersAnsweredAt > 3000
  }

  try { expandSections(); expandPointsFlyout() } catch (e) { /* keep reading */ }
  try {
    const card = pointsCard()
    if (card && card.getAttribute('aria-expanded') === 'true') st.everExpanded = true
  } catch (e) { /* diagnostics only */ }
  let stats
  try { stats = readAll() } catch (e) { stats = empty() }
  let done = false
  try { done = complete(stats) } catch (e) { done = false }
  return {
    done: done || Date.now() >= deadline,
    complete: done,
    stats,
    hidden: document.visibilityState === 'hidden',
    presses: st.presses,
    flyoutOpened: st.everExpanded,
  }
}
