// One wrapper for executeScript: a hard deadline (a navigation or a closed
// tab can leave the call hanging) and the first frame's result. pollPage()
// drives the page-side "one step" functions from the worker.

export class StepError extends Error {}

// Chrome's injection errors, in words a person can act on.
export function friendlyError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  if (/showing error page/i.test(text)) return 'the page did not load (offline, or Bing is unreachable)'
  if (tabGone(e)) return 'the tab was closed'
  if (/Cannot access contents|Missing host permission/i.test(text)) return 'the page is not one the extension may read'
  return text
}

// The tab (or its window) is gone for good: polling it again cannot help.
export function tabGone(e: unknown): boolean {
  const text = e instanceof Error ? e.message : String(e)
  return /No tab with id|tab was closed|Tabs cannot be edited|No window with id/i.test(text)
}

// What a hidden page means for the person reading the log.
export function hiddenNote(mode: 'separate' | 'current'): string {
  return mode === 'current'
    ? "the routine's tab was not the one on screen, and Chrome pauses hidden pages"
    : 'the routine window was covered or minimized, and Chrome pauses hidden pages'
}

export function withTimeout<T>(promise: Promise<T>, ms: number, what: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout>
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StepError(`${what} timed out`)), ms)
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type PageFunc = (...args: any[]) => unknown

export async function inject<F extends PageFunc>(
  tabId: number,
  func: F,
  args: Parameters<F>,
  timeoutMs: number,
): Promise<Awaited<ReturnType<F>> | null> {
  const results = await withTimeout(
    chrome.scripting.executeScript({ target: { tabId }, func, args } as chrome.scripting.ScriptInjection<Parameters<F>, Awaited<ReturnType<F>>>),
    timeoutMs,
    'Page script',
  )
  return (results?.[0]?.result ?? null) as Awaited<ReturnType<F>> | null
}

export async function injectAllFrames<F extends PageFunc>(
  tabId: number,
  func: F,
  args: Parameters<F>,
  timeoutMs: number,
): Promise<{ frameId: number; result: Awaited<ReturnType<F>> }[]> {
  const results = await withTimeout(
    chrome.scripting.executeScript({ target: { tabId, allFrames: true }, func, args } as chrome.scripting.ScriptInjection<Parameters<F>, Awaited<ReturnType<F>>>),
    timeoutMs,
    'Page script',
  )
  return (results || []).map((r) => ({ frameId: r.frameId, result: r.result as Awaited<ReturnType<F>> }))
}

export async function injectFrame<F extends PageFunc>(
  tabId: number,
  frameId: number,
  func: F,
  args: Parameters<F>,
  timeoutMs: number,
): Promise<Awaited<ReturnType<F>> | null> {
  const results = await withTimeout(
    chrome.scripting.executeScript({ target: { tabId, frameIds: [frameId] }, func, args } as chrome.scripting.ScriptInjection<Parameters<F>, Awaited<ReturnType<F>>>),
    timeoutMs,
    'Page script',
  )
  return (results?.[0]?.result ?? null) as Awaited<ReturnType<F>> | null
}

// A page-side step: does one poll's worth of work and says whether it is
// done, how long to wait before the next call, and whether the page was
// hidden (document.visibilityState) while it ran.
export interface StepReply {
  done: boolean
  wait?: number
  hidden?: boolean
}

export interface Polled<R> {
  reply: R | null // the last answer, done or not
  done: boolean // the page said done before the worker's deadline
  hidden: boolean // any call saw the page hidden
  calls: number
}

const pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms))

// Calls a "one step" page function until it answers done, the worker's own
// deadline passes, or the tab goes away. The worker's timers are not
// throttled like a hidden page's, and each call runs in the page at once, so
// a covered or minimized routine window no longer stalls the wait. A call
// that fails (the page is still navigating, or showing an error page that
// Chrome reloads by itself) is retried for up to `failMs`; a closed tab
// throws at once (as inject() does), and so does a page that never answered.
export async function pollPage<F extends (...args: any[]) => StepReply>(
  tabId: number,
  func: F,
  args: Parameters<F>,
  opts: { deadlineMs: number; everyMs?: number; callMs?: number; failMs?: number; checkpoint?: () => void },
): Promise<Polled<ReturnType<F>>> {
  const until = Date.now() + opts.deadlineMs
  const every = opts.everyMs ?? 500
  let reply: ReturnType<F> | null = null
  let hidden = false
  let calls = 0
  let failure: unknown = null
  let failingSince = 0
  for (;;) {
    opts.checkpoint?.()
    const left = until - Date.now()
    try {
      const r = await inject(tabId, func, args, Math.max(1500, Math.min(opts.callMs ?? 10000, left)))
      calls++
      failingSince = 0
      if (r) {
        reply = r
        failure = null
        if (r.hidden) hidden = true
        if (r.done) {
          if (r.wait) await pause(r.wait)
          return { reply, done: true, hidden, calls }
        }
      }
    } catch (e) {
      if (tabGone(e)) throw e
      failure = e
      failingSince ||= Date.now()
      if (Date.now() - failingSince >= (opts.failMs ?? 10000)) break
    }
    const remaining = until - Date.now()
    if (remaining <= 0) break
    await pause(Math.min(reply?.wait ?? every, remaining))
  }
  if (!reply && failure) throw failure
  return { reply, done: false, hidden, calls }
}
