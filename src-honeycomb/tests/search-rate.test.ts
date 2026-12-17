import { test } from 'node:test'
import assert from 'node:assert/strict'
import { stats } from './fixtures.ts'
import {
  MAX_SEARCHES_PER_BATCH, POINTS_PER_SEARCH, RATE_MEMORY_DAYS, judgeSettlement, nextRate, readRate, rememberedRate,
  searchesFor, searchesNeeded, validRate,
} from '../src/core/verdicts.ts'

const NOW = new Date(2026, 11, 17, 12, 0)

test('batches are sized by the points a search earns', () => {
  assert.equal(searchesFor([40, 60]), 7)
  assert.equal(searchesFor([40, 60], 1), 20)
  assert.equal(searchesFor([40, 60], 5), 4)
  assert.equal(searchesFor([60, 60], 3), 0)
  assert.equal(searchesFor([70, 60], 3), 0)
  // An impossible rate falls back to the default instead of dividing by it.
  assert.equal(searchesFor([40, 60], 0), 7)
  assert.equal(searchesFor([40, 60], 2.5), 7)
  assert.equal(searchesFor([40, 60], 11), 7)
  // A misread pair cannot ask for hundreds of searches.
  assert.equal(searchesFor([0, 5000], 1), MAX_SEARCHES_PER_BATCH)
  assert.equal(searchesNeeded(stats(), NOW, 2), 10)
  assert.equal(searchesNeeded(stats(), NOW), 7)
  assert.equal(validRate(3), 3)
  assert.equal(validRate('3'), null)
})

test('a clean batch below the cap reads the exact rate', () => {
  assert.deepEqual(readRate([0, 9], [3, 9], 3), { rate: 1, clean: true })
  assert.deepEqual(readRate([40, 60], [52, 60], 4), { rate: 3, clean: true })
  assert.deepEqual(readRate([0, 60], [14, 60], 7), { rate: 2, clean: true })
  assert.deepEqual(readRate([0, 150], [50, 150], 10), { rate: 5, clean: true })
})

test('a batch where some searches did not count still reads a whole rate', () => {
  // One search the dashboard has not caught up with: 18 points over 7.
  assert.deepEqual(readRate([0, 60], [18, 60], 7), { rate: 3, clean: false })
  // 5 of 7 counted at 3 points: 15/7 rounds to 2, but 2 cannot make 15.
  assert.deepEqual(readRate([0, 60], [15, 60], 7), { rate: 3, clean: false })
  // 1 of 2 counted at 3 points.
  assert.deepEqual(readRate([0, 60], [3, 60], 2), { rate: 3, clean: false })
  // No whole rate up to 10 divides 13; the smallest that could reach it.
  assert.deepEqual(readRate([0, 150], [13, 150], 5), { rate: 3, clean: false })
})

test('batches that say nothing about the rate', () => {
  assert.equal(readRate([40, 60], [60, 60], 7), null, 'reached the cap')
  assert.equal(readRate([40, 60], [50, 90], 4), null, 'the cap changed')
  assert.equal(readRate([40, 60], [40, 60], 4), null, 'nothing moved')
  assert.equal(readRate([40, 60], [35, 60], 4), null, 'went down')
  assert.equal(readRate([0, 60], [9, 60], 20), null, 'most searches did not count')
  assert.equal(readRate([0, 200], [110, 200], 10), null, 'over 10 a search')
  assert.equal(readRate([0, 60], [9, 60], 0), null, 'no searches')
  assert.equal(readRate(null, [9, 60], 3), null)
  assert.equal(readRate([0, 60], null, 3), null)
})

test('only a clean reading may lower the rate', () => {
  assert.equal(nextRate(3, { rate: 1, clean: true }), 1)
  assert.equal(nextRate(3, { rate: 5, clean: true }), 5)
  assert.equal(nextRate(3, { rate: 2, clean: false }), 3)
  assert.equal(nextRate(1, { rate: 3, clean: false }), 3)
  assert.equal(nextRate(2, null), 2)
})

test('a learned rate: today as is; a higher one for a week', () => {
  assert.equal(rememberedRate({ day: '2026-12-17', pointsPerSearch: 1 }, NOW), 1)
  assert.equal(rememberedRate({ day: '2026-12-17', pointsPerSearch: 5 }, NOW), 5)
  assert.equal(rememberedRate({ day: '2026-12-11', pointsPerSearch: 5 }, NOW), 5)
  // A low rate from another day may have been searches that did not count.
  assert.equal(rememberedRate({ day: '2026-12-16', pointsPerSearch: 1 }, NOW), POINTS_PER_SEARCH)
  assert.equal(RATE_MEMORY_DAYS, 7)
  assert.equal(rememberedRate({ day: '2026-12-10', pointsPerSearch: 5 }, NOW), POINTS_PER_SEARCH)
  assert.equal(rememberedRate({ day: '2026-12-18', pointsPerSearch: 5 }, NOW), POINTS_PER_SEARCH, 'from the future')
  assert.equal(rememberedRate({ day: 'yesterday', pointsPerSearch: 5 }, NOW), POINTS_PER_SEARCH)
  assert.equal(rememberedRate({ day: '2026-12-17', pointsPerSearch: 40 }, NOW), POINTS_PER_SEARCH)
  assert.equal(rememberedRate(null, NOW), POINTS_PER_SEARCH)
})

test('the next batch is sized at the learned rate', () => {
  const go = judgeSettlement(1, [0, 9], [3, 9], 3, 1)
  assert.equal(go.verdict, 'continue')
  assert.equal(go.more, 6)
  assert.equal(judgeSettlement(1, [0, 9], [3, 9]).more, 2)
  assert.equal(judgeSettlement(2, [3, 9], [9, 9], 3, 1).reason, 'cap')
})
