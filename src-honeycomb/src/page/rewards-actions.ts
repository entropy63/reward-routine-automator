// @ts-nocheck
// Page-side Rewards actions: opening a section's tiles and claiming points.
// Injected with executeScript({ func }); each function is self-contained.
// Matching rules follow Gingerbread's live-tuned versions.

// Opens up to `maxOpen` unfinished tiles of the section whose heading matches
// one of `names`. Resolves with the number opened, 0 when nothing was left,
// or -1 when the section never appeared. `skipSpent` also skips "reward up
// only" tiles. Tiles open in new tabs; the worker collects and closes them.
export function openSectionTiles(names: string[], maxOpen: number, skipSpent: boolean, timeoutMs: number): Promise<number> {
  return new Promise((resolve) => {
    const deadline = Date.now() + (Number(timeoutMs) || 30000)
    const wanted = names.map((n) => String(n).toLowerCase())
    const limit = Math.min(Number(maxOpen) > 0 ? Number(maxOpen) : 20, 20)
    const textOf = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()
    let expanded = false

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

    function attempt() {
      if (Date.now() >= deadline) { resolve(-1); return }
      const h = heading()
      const found = h && scopeOf(h)
      if (!found) { setTimeout(attempt, 500); return }
      const candidates = candidatesIn(found.scope)
      if (!candidates.length) {
        const toggle = !expanded && found.disclosure && found.disclosure.querySelector('[aria-expanded="false"]')
        if (toggle) { expanded = true; toggle.click() }
        setTimeout(attempt, 500)
        return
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
      if (!open.length) { resolve(0); return }
      const toClick = open.slice(0, limit)
      let opened = 0
      toClick.forEach((el, i) => {
        setTimeout(() => {
          try {
            // An activity must open in its own tab, never replace this page.
            if (el.tagName === 'A' && el.target !== '_blank') { el.target = '_blank'; el.rel = 'noopener' }
            el.click()
            opened++
          } catch (e) { /* counted as not opened */ }
          if (i === toClick.length - 1) setTimeout(() => resolve(opened), 400)
        }, i * 900)
      })
    }
    attempt()
  })
}

// Claims pending points from the dashboard's "Ready to claim" card.
// Resolves { outcome: 'claimed' | 'nothing' | 'failed' | 'unknown', points?, reason? }.
export interface ClaimResult { outcome: 'claimed' | 'nothing' | 'failed' | 'unknown'; points?: number | null; reason?: string }
export function claimPoints(timeoutMs: number): Promise<ClaimResult> {
  return new Promise((resolve) => {
    const deadline = Date.now() + (Number(timeoutMs) || 30000)
    const textOf = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim().toLowerCase()
    const pageText = () => ((document.body && document.body.innerText) || '').replace(/\s+/g, ' ').toLowerCase()
    let lastPress = 0
    let claimedPoints = null
    let pressedClaim = false
    const startedAt = Date.now()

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
    function tile() {
      return Array.from(document.querySelectorAll('button')).find((el) => textOf(el).includes('ready to claim')) ||
        Array.from(document.querySelectorAll('div.cursor-pointer')).find((el) => textOf(el).includes('ready to claim')) || null
    }
    function dialog(t) {
      const ds = Array.from(document.querySelectorAll('section[role="dialog"], [role="dialog"]'))
      return ds.find((el) => textOf(el).includes('claim points')) ||
        (t && t.getAttribute('aria-expanded') === 'true' ? ds[0] : null) || null
    }
    const isDismiss = (el) => ['close', 'dismiss'].includes((el.getAttribute('aria-label') || '').trim().toLowerCase())
    const isDisabled = (el) => el.disabled === true || el.getAttribute('aria-disabled') === 'true' || el.hasAttribute('data-disabled')
    function claimButton(d) {
      const bs = Array.from(d.querySelectorAll('button, [role="button"], div.cursor-pointer')).filter((el) => !isDismiss(el))
      return bs.find((el) => textOf(el).includes('claim points')) || bs.find((el) => /claim/.test(textOf(el))) || null
    }

    function step() {
      const text = pageText()
      if (text.includes('successfully claimed')) { resolve({ outcome: 'claimed', points: claimedPoints }); return }
      if (text.includes('no points to claim')) { resolve({ outcome: 'nothing' }); return }
      if (text.includes('error claiming')) { resolve({ outcome: 'failed', reason: 'Rewards showed a claim error' }); return }
      if (Date.now() >= deadline) {
        resolve(pressedClaim ? { outcome: 'unknown', points: claimedPoints, reason: 'no confirmation seen' }
          : { outcome: 'failed', reason: 'claim panel did not open' })
        return
      }
      const t = tile()
      const d = dialog(t)
      if (pressedClaim) {
        if (!d && !t) { resolve({ outcome: 'claimed', points: claimedPoints }); return }
      } else if (d) {
        const b = claimButton(d)
        if (b && !isDisabled(b)) {
          const m = textOf(b).match(/\d[\d,]*/)
          claimedPoints = m ? Number(m[0].replace(/,/g, '')) : null
          pressedClaim = true
          press(b)
        }
      } else if (t) {
        if (Date.now() - lastPress > 1500) { lastPress = Date.now(); press(t) }
      } else if (Date.now() - startedAt > 10000) {
        resolve({ outcome: 'nothing' }) // no tile after hydration: nothing pending
        return
      }
      setTimeout(step, 500)
    }
    step()
  })
}
