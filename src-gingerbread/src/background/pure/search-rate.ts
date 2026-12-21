// Points one search earns varies by account: the live scan showed 15/15 and
// 60/60 search pairs, so the fixed 3 (level 2) is only the FALLBACK. The rate
// is learned from what batches actually did — the search-pair delta divided by
// the searches the batch ran — and smoothed with a rolling median, so one
// lagging dashboard read or one half-counted batch cannot swing batch sizes.
// Pure: storage and the batch driver live in routine/search.ts.

export const DEFAULT_POINTS_PER_SEARCH = 3
export const RATE_WINDOW = 9          // newest samples kept
export const RATE_MIN_SAMPLES = 2     // fewer than this: still the fallback
export const RATE_MIN = 1
export const RATE_MAX = 30            // above this a sample is a misread, not a rate

function validRate(v: unknown): v is number {
  return typeof v === 'number' && Number.isFinite(v) && v > 0
}

// One batch's evidence, or null when it proves nothing. Ignored on purpose:
// no movement (searches not counting — that is a stop signal, not a rate of 0),
// a pair that went backwards, a changed denominator (different level/cap), and
// a pair that reached its cap (the cap clips the delta, so it only
// UNDER-states the rate).
export function rateSample(
  searches: number,
  before: [number, number] | null | undefined,
  after: [number, number] | null | undefined,
): number | null {
  if (!before || !after || !Number.isFinite(searches) || searches < 1) return null
  if (before[1] !== after[1]) return null
  if (after[0] >= after[1]) return null
  const delta = after[0] - before[0]
  if (!(delta > 0)) return null
  const rate = delta / searches
  return rate > RATE_MAX ? null : Math.round(rate * 100) / 100
}

// Append a sample, keeping the newest RATE_WINDOW. Junk samples and junk
// stored lists are dropped rather than trusted.
export function pushRateSample(stored: unknown, sample: number): number[] {
  const list = Array.isArray(stored) ? stored.filter(validRate) : []
  if (validRate(sample)) list.push(sample)
  return list.slice(-RATE_WINDOW)
}

// The rate to size batches with: median of the stored samples, clamped, or the
// fallback until RATE_MIN_SAMPLES valid samples exist.
export function learnedPointsPerSearch(stored: unknown, fallback: number = DEFAULT_POINTS_PER_SEARCH): number {
  const list = (Array.isArray(stored) ? stored.filter(validRate) : []).sort((a, b) => a - b)
  if (list.length < RATE_MIN_SAMPLES) return fallback
  const mid = list.length >> 1
  const median = list.length % 2 ? list[mid] : (list[mid - 1] + list[mid]) / 2
  return Math.min(RATE_MAX, Math.max(RATE_MIN, Math.round(median * 100) / 100))
}
