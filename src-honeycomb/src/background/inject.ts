// One wrapper for executeScript: a hard deadline (a navigation or a closed
// tab can leave the call hanging) and the first frame's result.

export class StepError extends Error {}

// Chrome's injection errors, in words a person can act on.
export function friendlyError(e: unknown): string {
  const text = e instanceof Error ? e.message : String(e)
  if (/showing error page/i.test(text)) return 'the page did not load (offline, or Bing is unreachable)'
  if (/No tab with id|tab was closed|Tabs cannot be edited/i.test(text)) return 'the tab was closed'
  if (/Cannot access contents|Missing host permission/i.test(text)) return 'the page is not one the extension may read'
  return text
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
