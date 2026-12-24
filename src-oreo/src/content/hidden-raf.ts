// Lets a Bing or Rewards page finish rendering while it is hidden (8.1.2).
//
// The automation window sits behind the user's browser (8.3.0), and Windows
// counts a fully covered window as hidden. Chrome never runs
// requestAnimationFrame in a hidden tab, and React puts streamed content
// on the page inside that very callback: the page stays on its placeholders,
// and every reader and tile opener finds nothing. This MAIN-world,
// document_start script also runs such a callback from a timer while the tab is
// hidden. A visible page keeps the browser's own timing, and nothing else about
// the page is changed.

(function () {
  const w = window as Window & { __oreoHiddenRaf?: boolean }
  if (w.__oreoHiddenRaf) return
  w.__oreoHiddenRaf = true

  const request = window.requestAnimationFrame.bind(window)
  const cancel = window.cancelAnimationFrame.bind(window)
  const waiting = new Map<number, () => void>()
  const timers = new Map<number, number>()

  const forget = (id: number): void => {
    waiting.delete(id)
    window.clearTimeout(timers.get(id))
    timers.delete(id)
  }
  const arm = (id: number): void => {
    if (!timers.has(id)) timers.set(id, window.setTimeout(() => waiting.get(id)?.(), 50))
  }

  window.requestAnimationFrame = (callback: FrameRequestCallback): number => {
    const id = request((time) => { forget(id); callback(time) })
    waiting.set(id, () => { cancel(id); forget(id); callback(performance.now()) })
    if (document.visibilityState === 'hidden') arm(id)
    return id
  }
  window.cancelAnimationFrame = (id: number): void => { cancel(id); forget(id) }

  // A tab hidden halfway through leaves its frames waiting: hand them over too.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') for (const id of [...waiting.keys()]) arm(id)
  })
})()
