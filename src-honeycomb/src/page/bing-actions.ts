// @ts-nocheck
// Page-side Bing actions: handing an image to visual search. (Typing a search
// lives in search-keys.ts.) Injected with executeScript({ func }); each function is
// self-contained.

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
