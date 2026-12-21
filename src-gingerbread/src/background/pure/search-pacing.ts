// Pure decisions for pacing a search from the service worker.
//
// Why this exists: typing used to be paced by setTimeout calls INSIDE the Bing
// page. When the routine window is covered or hidden, Chrome throttles page
// timers (about one tick a second, and harder after a few minutes), so a
// 40-character query could outlive its page lease and be retried. The worker's
// own timers are not throttled that way, so the worker now owns the clock: it
// asks this module for a plan (what to type, how long to wait after each piece)
// and the page only performs one instant action per call
// (injections/typed-search.ts). Nothing here touches chrome.* or the clock; the
// randomness is injected so the shape of a plan is testable.

export interface TypingStep {
  text: string
  waitAfterMs: number
}

export interface TypingPlan {
  steps: TypingStep[]
  // The pause between the last character and pressing submit.
  submitWaitMs: number
}

// Same cadence the page-side loop always used: 80–260ms a key, with a rare
// (about 1 in 12) longer hesitation, then 0.4–1.2s before submitting.
export function typingPlan(query: string, random: () => number = Math.random): TypingPlan {
  const steps: TypingStep[] = []
  for (const char of query) {
    const hesitation = random() < 0.08 ? 200 + random() * 400 : 0
    steps.push({ text: char, waitAfterMs: Math.round(80 + random() * 180 + hesitation) })
  }
  return { steps, submitWaitMs: Math.round(400 + random() * 800) }
}

export function planTotalMs(plan: TypingPlan): number {
  return plan.steps.reduce((sum, step) => sum + step.waitAfterMs, plan.submitWaitMs)
}

// A long query must still finish inside the attempt's lease. If the plan is too
// slow, every wait shrinks by the same factor — the rhythm stays human-shaped,
// just faster — rather than truncating the query or failing the attempt.
export function fitPlanToBudget(plan: TypingPlan, budgetMs: number): TypingPlan {
  const total = planTotalMs(plan)
  if (total <= budgetMs) return plan
  const factor = Number.isFinite(budgetMs) && budgetMs > 0 && total > 0 ? budgetMs / total : 0
  return {
    steps: plan.steps.map(step => ({ text: step.text, waitAfterMs: Math.floor(step.waitAfterMs * factor) })),
    submitWaitMs: Math.floor(plan.submitWaitMs * factor),
  }
}

export type SearchRoute = 'url' | 'typed'

// The first search of a batch goes straight to the results URL: the tab was
// just opened (or reset to Bing's home page after a failure), and a cold page
// is where a typing attempt is most likely to find a half-rendered box. Every
// later search is typed into the results page's box, like a person would.
export function chooseSearchRoute(batch: { submitted?: number }): SearchRoute {
  const submitted = Number(batch.submitted)
  return Number.isFinite(submitted) && submitted > 0 ? 'typed' : 'url'
}

// Only 'the page has no box / no way to submit' is rescued by navigating to the
// results URL. A stop, an expired lease, or a script that threw is not: the
// run should honour the stop, and the retry machinery owns the rest.
export function routeAfterTypedFailure(reason: string | undefined): 'url' | 'fail' {
  return reason === 'missing-input' || reason === 'missing-submit' ? 'url' : 'fail'
}

export function searchResultsUrl(query: string): string {
  return `https://www.bing.com/search?q=${encodeURIComponent(query)}`
}

// The submission receipt: the tab is on a Bing results page for exactly this
// query. A receipt of submission, never a claim that points were credited.
export function isResultsPageFor(url: string | undefined, query: string): boolean {
  try {
    const parsed = new URL(url || '')
    return parsed.protocol === 'https:' &&
      (parsed.hostname === 'bing.com' || parsed.hostname.endsWith('.bing.com')) &&
      parsed.pathname === '/search' && parsed.searchParams.get('q') === query
  } catch { return false }
}
