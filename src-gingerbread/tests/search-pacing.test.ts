import test from 'node:test'
import assert from 'node:assert/strict'
import {
  typingPlan,
  fitPlanToBudget,
  planTotalMs,
  chooseSearchRoute,
  routeAfterTypedFailure,
  searchResultsUrl,
  isResultsPageFor,
} from '../src/background/pure/search-pacing.ts'

const fixed = (value: number) => () => value

test('typingPlan: one step per character, in order, with a human gap after each', () => {
  const plan = typingPlan('cat', fixed(0.5))
  assert.deepEqual(plan.steps.map(step => step.text), ['c', 'a', 't'])
  for (const step of plan.steps) assert.ok(step.waitAfterMs >= 80 && step.waitAfterMs <= 260 + 600)
  assert.ok(plan.submitWaitMs >= 400 && plan.submitWaitMs <= 1200)
})

test('typingPlan: rare hesitation adds a longer pause', () => {
  const quick = typingPlan('a', fixed(0.5)).steps[0].waitAfterMs
  const hesitant = typingPlan('a', fixed(0.01)).steps[0].waitAfterMs
  assert.ok(hesitant > quick + 100)
})

test('typingPlan: empty query yields no steps', () => {
  assert.deepEqual(typingPlan('', fixed(0.5)).steps, [])
})

test('fitPlanToBudget: leaves a plan that already fits untouched', () => {
  const plan = typingPlan('cat', fixed(0.5))
  assert.deepEqual(fitPlanToBudget(plan, planTotalMs(plan) + 1), plan)
})

test('fitPlanToBudget: shrinks waits so a long query still fits the lease', () => {
  const plan = typingPlan('a'.repeat(90), fixed(0.5))
  assert.ok(planTotalMs(plan) > 8000)
  const fitted = fitPlanToBudget(plan, 8000)
  assert.ok(planTotalMs(fitted) <= 8000)
  assert.equal(fitted.steps.length, 90)
  assert.ok(fitted.steps.every(step => step.waitAfterMs >= 0))
})

test('fitPlanToBudget: a non-positive budget gives zero waits, not negatives', () => {
  const fitted = fitPlanToBudget(typingPlan('ab', fixed(0.5)), -5)
  assert.equal(planTotalMs(fitted), 0)
})

test('chooseSearchRoute: first search of a batch goes by results URL, later ones are typed', () => {
  assert.equal(chooseSearchRoute({ submitted: 0 }), 'url')
  assert.equal(chooseSearchRoute({ submitted: 1 }), 'typed')
  assert.equal(chooseSearchRoute({ submitted: 7 }), 'typed')
  assert.equal(chooseSearchRoute({ submitted: undefined }), 'url')
  assert.equal(chooseSearchRoute({ submitted: -3 }), 'url')
})

test('routeAfterTypedFailure: a missing box or button falls back to the results URL', () => {
  assert.equal(routeAfterTypedFailure('missing-input'), 'url')
  assert.equal(routeAfterTypedFailure('missing-submit'), 'url')
})

test('routeAfterTypedFailure: stop, expiry and other failures are not rescued by navigating', () => {
  for (const reason of ['stopped-or-expired', 'typing-deadline', 'typing-failed', 'submit-failed', undefined, '']) {
    assert.equal(routeAfterTypedFailure(reason), 'fail')
  }
})

test('searchResultsUrl: encodes the query on bing.com/search', () => {
  const url = new URL(searchResultsUrl('cats & dogs?'))
  assert.equal(url.origin, 'https://www.bing.com')
  assert.equal(url.pathname, '/search')
  assert.equal(url.searchParams.get('q'), 'cats & dogs?')
})

test('isResultsPageFor: accepts the exact results page, rejects others', () => {
  assert.equal(isResultsPageFor('https://www.bing.com/search?q=cats&form=QBLH', 'cats'), true)
  assert.equal(isResultsPageFor('https://bing.com/search?q=cats', 'cats'), true)
  assert.equal(isResultsPageFor('https://www.bing.com/search?q=dogs', 'cats'), false)
  assert.equal(isResultsPageFor('https://www.bing.com/', 'cats'), false)
  assert.equal(isResultsPageFor('https://evilbing.com/search?q=cats', 'cats'), false)
  assert.equal(isResultsPageFor('not a url', 'cats'), false)
  assert.equal(isResultsPageFor(undefined, 'cats'), false)
})
