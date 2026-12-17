// @ts-nocheck
// Page-side Bing actions: typing a search and handing an image to visual
// search. Injected with executeScript({ func }); each function is
// self-contained.

// Types `query` into Bing's search box one character at a time and submits.
// Resolves { ok, reason? } BEFORE submitting (in the next task), so the
// navigation cannot swallow the reply; the worker confirms the results page.
export function typeSearch(query: string, expiresAt: number): Promise<{ ok: boolean; reason?: string }> {
  return new Promise((resolve) => {
    const marker = {}
    window.__honeycombSearch = marker
    let done = false
    const finish = (ok, reason) => {
      if (done) return
      done = true
      resolve(reason ? { ok, reason } : { ok })
    }
    const alive = () => !done && Date.now() < expiresAt && window.__honeycombSearch === marker
    const input = document.querySelector('#sb_form_q') || document.querySelector('textarea[name="q"]') ||
      document.querySelector('input[name="q"]') || document.querySelector('input[type="search"]')
    if (!input) { finish(false, 'search box not found'); return }
    const form = document.querySelector('#sb_form') || input.form
    const button = document.querySelector('#sb_form_go') || (form && form.querySelector('[type="submit"]'))
    if (!button && !form) { finish(false, 'search button not found'); return }

    const proto = Object.getPrototypeOf(input)
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set
    const setValue = (v) => (setter ? setter.call(input, v) : (input.value = v))
    const key = (type, k) => input.dispatchEvent(new KeyboardEvent(type, { key: k, bubbles: true, cancelable: true, composed: true }))

    input.focus()
    setValue('')
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' }))
    let i = 0
    function next() {
      if (!alive()) { finish(false, 'typing expired'); return }
      if (i >= query.length) {
        setTimeout(() => {
          if (!alive()) { finish(false, 'typing expired'); return }
          finish(true)
          setTimeout(() => {
            if (window.__honeycombSearch !== marker || Date.now() >= expiresAt) return
            try {
              if (button) button.click()
              else if (typeof form.requestSubmit === 'function') form.requestSubmit()
              else form.submit()
            } catch (e) { /* the worker sees no navigation and retries */ }
          }, 0)
        }, 400 + Math.random() * 800)
        return
      }
      const ch = query[i++]
      key('keydown', ch)
      setValue(input.value + ch)
      input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: ch }))
      key('keyup', ch)
      setTimeout(next, 70 + Math.random() * 170 + (Math.random() < 0.08 ? 200 + Math.random() * 400 : 0))
    }
    next()
  })
}

// Clicks the camera ("search using an image") in the top frame. Gingerbread's
// live-tuned finder: stable ids first, then whole label phrases (a bare
// "image" would match the Images link and navigate away). Exactly one click:
// some Bing handlers toggle the dialog, so a pointer pair plus a click would
// open and shut it. `hidden` reports the page's visibility for the log.
export function openVisualSearch(): { ok: boolean; detail: string; hidden: boolean } {
  const hidden = document.visibilityState === 'hidden'
  const selectors = ['#sbsbi', '#sb_sbi', '#sbi_b', ".sbihpicn[role='button']", '.sbicampl',
    "[aria-label*='search using an image' i]", "[aria-label*='search by image' i]", "[aria-label*='visual search' i]",
    "[title*='search using an image' i]", "[title*='visual search' i]"]
  const phrases = ['search using an image', 'search by image', 'search with an image', 'visual search', 'باستخدام صورة']
  // A <label> bound to a file input opens the OS file picker, which an
  // extension cannot drive.
  const opensPicker = (el) => el.tagName === 'LABEL' || !!el.querySelector?.('input[type="file"]') ||
    (el.getAttribute('for') && document.getElementById(el.getAttribute('for'))?.type === 'file')
  const visible = (el) => {
    const r = el.getBoundingClientRect()
    const s = getComputedStyle(el)
    return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none'
  }
  for (const sel of selectors) {
    let found = []
    try { found = Array.from(document.querySelectorAll(sel)).filter((el) => !opensPicker(el)) } catch (e) { continue }
    const hit = found.find(visible) || found[0]
    if (hit) { hit.scrollIntoView({ block: 'center' }); hit.click(); return { ok: true, detail: sel, hidden } }
  }
  for (const el of Array.from(document.querySelectorAll("button, a, div[role='button'], span[role='button']"))) {
    const label = (el.getAttribute('aria-label') || el.title || el.innerText || '').toLowerCase()
    if (phrases.some((p) => label.includes(p)) && !opensPicker(el)) {
      el.scrollIntoView({ block: 'center' })
      el.click()
      return { ok: true, detail: 'label', hidden }
    }
  }
  return { ok: false, detail: 'camera button not found', hidden }
}

// Runs in every frame: reports whether this frame has an image file input.
export function hasImageInput(): boolean {
  return Array.from(document.querySelectorAll('input[type="file"]')).some((el) => !el.accept || /image/i.test(el.accept))
}

// Hands the image to the frame's file input the way a picked file arrives.
// With `allowDrop` (the last attempts only, since neither route can be
// verified) it falls back to the dialog's drop target, then to a paste.
export function attachImage(base64: string, mimeType: string, allowDrop: boolean): { ok: boolean; detail: string } {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0))
  const file = new File([new Blob([bytes], { type: mimeType })], 'photo.jpg', { type: mimeType })
  const transfer = () => { const dt = new DataTransfer(); dt.items.add(file); return dt }
  const byId = ['sb_fileinput', 'sbfileinput', 'sbi_file', 'vs_fileinput'].map((id) => document.getElementById(id)).filter((el) => el && el.type === 'file')
  const inputs = byId.concat(Array.from(document.querySelectorAll('input[type="file"]')).filter((el) => !byId.includes(el)))
  const input = inputs.find((el) => !el.accept || /image/i.test(el.accept)) || inputs[0]
  if (input) {
    try {
      input.files = transfer().files
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      return { ok: true, detail: 'file input' }
    } catch (e) { return { ok: false, detail: 'file input rejected the image' } }
  }
  if (!allowDrop) return { ok: false, detail: 'no file input' }
  // textContent, not innerText: innerText forces a layout per element.
  const zone = document.querySelector("[data-drop-target], .vs_dropzone, #sb_vsdrop, [class*='dropzone' i], [class*='drop-zone' i]") ||
    Array.from(document.querySelectorAll('div, section, form')).find((el) => {
      if (el.children.length >= 30) return false
      const text = (el.textContent || '').toLowerCase()
      return text.includes('drag') && text.includes('drop')
    })
  if (zone) {
    const dt = transfer()
    for (const type of ['dragenter', 'dragover', 'drop']) zone.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true, composed: true }))
    return { ok: true, detail: 'drop zone (unverified)' }
  }
  try {
    const target = document.querySelector("input[type='text'], textarea") || document.body
    target.dispatchEvent(new ClipboardEvent('paste', { clipboardData: transfer(), bubbles: true, cancelable: true }))
    return { ok: true, detail: 'paste (unverified)' }
  } catch (e) { return { ok: false, detail: 'no file input, drop zone or paste target' } }
}
