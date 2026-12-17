import { test } from 'node:test'
import assert from 'node:assert/strict'
import { dailyGains, goalForecast, recentPace, recordBalance, HISTORY_DAYS } from '../src/core/history.ts'
import { firstFresh, localQuery, parseBingSuggest, parseTrendTitles, parseWikipedia, rememberQuery, trimQuery } from '../src/core/queries.ts'

test('history keeps one point per day, sorted and capped', () => {
  let h = recordBalance([], '2026-12-02', 120)
  h = recordBalance(h, '2026-12-01', 100)
  h = recordBalance(h, '2026-12-02', 150)
  assert.deepEqual(h, [{ day: '2026-12-01', points: 100 }, { day: '2026-12-02', points: 150 }])
  let long: typeof h = []
  for (let i = 0; i < HISTORY_DAYS + 10; i++) long = recordBalance(long, `2026-${String(1 + Math.floor(i / 28)).padStart(2, '0')}-${String(1 + (i % 28)).padStart(2, '0')}`, i)
  assert.equal(long.length, HISTORY_DAYS)
})

test('pace ignores redemptions; goal forecast', () => {
  const h = [{ day: 'a', points: 100 }, { day: 'b', points: 200 }, { day: 'c', points: 50 }, { day: 'd', points: 150 }]
  assert.deepEqual(dailyGains(h).map((g) => g.gain), [100, -150, 100])
  assert.equal(recentPace(h), 100)
  assert.deepEqual(goalForecast(150, 1150, 100), { remaining: 1000, percent: 13, days: 10 })
  assert.equal(goalForecast(150, 0, 100), null)
  assert.equal(goalForecast(2000, 1000, null)!.days, 0)
})

test('query parsing', () => {
  assert.deepEqual(parseBingSuggest(['chess', ['chess', 'chess openings', 'ab']], 'chess'), ['chess openings'])
  assert.deepEqual(parseBingSuggest({}, 'x'), [])
  assert.equal(parseWikipedia({ title: 'Ada Lovelace' }), 'Ada Lovelace')
  assert.equal(parseWikipedia(null), null)
  const rss = '<rss><item><title><![CDATA[Big Game]]></title></item><item><title>Tom &amp; Jerry</title></item><item><title>Big Game</title></item></rss>'
  assert.deepEqual(parseTrendTitles(rss), ['Big Game', 'Tom & Jerry'])
  assert.deepEqual(parseTrendTitles('<!DOCTYPE x><item><title>a</title></item>'), [])
  assert.ok(trimQuery('word '.repeat(40)).length <= 90)
  assert.match(localQuery(() => 0), /^\w/)
})

test('recent queries are skipped and remembered once', () => {
  const recent = rememberQuery(rememberQuery([], 'Chess Openings'), 'chess openings ')
  assert.deepEqual(recent, ['chess openings'])
  assert.equal(firstFresh(['Chess openings', 'Go rules'], recent), 'Go rules')
  assert.equal(firstFresh(['chess openings'], recent), null)
})

test('search URLs and trend geos', async () => {
  const { bingSearchUrl, trendGeo, TREND_GEOS } = await import('../src/core/queries.ts')
  assert.equal(bingSearchUrl('  black holes & stars '), 'https://www.bing.com/search?q=black%20holes%20%26%20stars&form=QBLH')
  const seen = new Set<string>()
  for (let d = 0; d < 8; d++) seen.add(trendGeo(new Date(Date.UTC(2026, 11, 1 + d, 12))))
  assert.deepEqual([...seen].sort(), [...TREND_GEOS].sort())
})

test('facts become short queries', async () => {
  const { parseFact } = await import('../src/core/queries.ts')
  assert.equal(parseFact({ text: 'Honey never spoils. Archaeologists found edible honey in tombs.' }), 'Honey never spoils')
  assert.equal(parseFact({ text: 'A group of flamingos is called a flamboyance' }), 'A group of flamingos is called a flamboyance')
  assert.equal(parseFact({ text: 'See www.example.com for more.' }), null)
  assert.equal(parseFact({ text: 'Too short.' }), null)
  assert.equal(parseFact(null), null)
})
