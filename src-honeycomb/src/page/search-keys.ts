// Page-side halves of a typed search. The worker owns the typing rhythm and
// calls these one at a time, so nothing here waits on a page timer (Chrome
// slows those down in hidden tabs). Each function is injected with
// executeScript({ func }) and serialized with toString(): it must not refer to
// anything outside its own body. The interfaces below are types only.
//
//   prepareSearchBox(token)        finds, focuses and clears Bing's box
//   typeSearchKey(token, ch)       types one character the way a key press does
//   submitSearchBox(token, query)  checks the box and presses search
//
// The token ties the calls of one attempt together: a new page or a newer
// prepare retires it, so a late call from an abandoned attempt does nothing.

interface Box {
  token: string
  input: HTMLInputElement | HTMLTextAreaElement
  form: HTMLFormElement | null
  button: HTMLElement | null
}

export interface BoxReply {
  ok: boolean
  reason?: string
}

export function prepareSearchBox(token: string): BoxReply {
  const input = (document.querySelector('#sb_form_q') || document.querySelector('textarea[name="q"]') ||
    document.querySelector('input[name="q"]') || document.querySelector('input[type="search"]')) as
    HTMLInputElement | HTMLTextAreaElement | null
  if (!input) return { ok: false, reason: 'search box not found' }
  const form = (document.querySelector('#sb_form') as HTMLFormElement | null) || input.form
  const button = (document.querySelector('#sb_form_go') as HTMLElement | null) ||
    (form ? (form.querySelector('input[type="submit"], button[type="submit"]') as HTMLElement | null) : null)
  if (!button && !form) return { ok: false, reason: 'search button not found' }
  ;(window as unknown as { __honeycombBox?: Box }).__honeycombBox = { token, input, form, button }
  input.focus()
  if (input.value) {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set
    if (setter) setter.call(input, '')
    else input.value = ''
    input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'deleteContentBackward' }))
  }
  return { ok: true }
}

export function typeSearchKey(token: string, ch: string): BoxReply {
  const box = (window as unknown as { __honeycombBox?: Box }).__honeycombBox
  if (!box || box.token !== token) return { ok: false, reason: 'the page changed while typing' }
  const input = box.input
  if (!input.isConnected) return { ok: false, reason: 'the search box went away while typing' }
  if (document.activeElement !== input) input.focus()
  const upper = ch.toUpperCase()
  const code = ch === ' ' ? 'Space' : /^[a-z]$/i.test(ch) ? 'Key' + upper : /^\d$/.test(ch) ? 'Digit' + ch : ''
  const keyCode = ch === ' ' ? 32 : /^[a-z\d]$/i.test(ch) ? upper.charCodeAt(0) : 0
  const fire = (type: string) => input.dispatchEvent(new KeyboardEvent(type, {
    key: ch, code, keyCode, which: keyCode, charCode: type === 'keypress' ? ch.charCodeAt(0) : 0,
    bubbles: true, cancelable: true, composed: true,
  } as KeyboardEventInit))
  fire('keydown')
  fire('keypress')
  const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), 'value')?.set
  const next = input.value + ch
  if (setter) setter.call(input, next)
  else input.value = next
  input.dispatchEvent(new InputEvent('input', { bubbles: true, composed: true, inputType: 'insertText', data: ch }))
  fire('keyup')
  return { ok: true }
}

// Answers first and presses search in the next task (one plain timer, not a
// chain, so even a hidden page runs it within about a second): a navigation
// that starts inside this call could swallow the executeScript reply. The
// worker confirms the search by the results URL.
export function submitSearchBox(token: string, query: string): BoxReply {
  const w = window as unknown as { __honeycombBox?: Box }
  const box = w.__honeycombBox
  if (!box || box.token !== token) return { ok: false, reason: 'the page changed before searching' }
  const norm = (s: string) => s.replace(/\s+/g, ' ').trim().toLowerCase()
  if (norm(box.input.value) !== norm(query)) return { ok: false, reason: 'the box did not hold the whole query' }
  setTimeout(() => {
    const now = w.__honeycombBox
    if (!now || now.token !== token) return
    now.token = '' // one press per attempt
    try {
      if (now.button && now.button.isConnected) now.button.click()
      else if (now.form && typeof now.form.requestSubmit === 'function') now.form.requestSubmit()
      else if (now.form) now.form.submit()
    } catch {
      /* no navigation follows; the worker sends the query by its URL */
    }
  }, 0)
  return { ok: true }
}
