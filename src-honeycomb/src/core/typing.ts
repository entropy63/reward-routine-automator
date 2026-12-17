// The rhythm of a typed search. The worker types one character per page call
// and waits between them by these numbers, so the pace comes from the
// worker's own timers and not from the page's, which Chrome slows down in
// hidden tabs. Pure, so the rhythm is covered by tests.

export const KEY_MIN_MS = 70
export const KEY_MAX_MS = 230

export interface TypingPlan {
  beforeFirst: number // after focusing the box, before the first key
  after: number[] // after[i]: the wait after typing query[i], before the next key
  beforeSubmit: number // the last look at the box before pressing search
}

// About 70-230 ms a key, now and then a longer pause between words and a
// rare hesitation anywhere, like a person typing a query they have in mind.
export function typingPlan(query: string, random: () => number = Math.random): TypingPlan {
  const key = () => KEY_MIN_MS + random() * (KEY_MAX_MS - KEY_MIN_MS)
  const after: number[] = []
  for (let i = 0; i < query.length - 1; i++) {
    let ms = key()
    if (query[i] === ' ' && random() < 0.3) ms += 200 + random() * 450
    else if (random() < 0.03) ms += 150 + random() * 350
    after.push(Math.round(ms))
  }
  return {
    beforeFirst: Math.round(key()),
    after,
    beforeSubmit: Math.round(350 + random() * 650),
  }
}

export function planDuration(plan: TypingPlan): number {
  return plan.beforeFirst + plan.after.reduce((a, b) => a + b, 0) + plan.beforeSubmit
}
