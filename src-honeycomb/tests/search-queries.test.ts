import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  QUERY_PAIRS, QUERY_POOLS, QUESTIONS, SOURCE_COOLDOWN_MAX_MS, SourceCooldowns, firstSentence, isResultsFor, localQuery,
  parseBingSuggest, parseFact, parseWikipedia, resultsQuery, seedTopic, shortenSentence, sourceCooldownMs,
} from '../src/core/queries.ts'

function seeded(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

const NOW = new Date(2026, 11, 17, 12, 0)

test('built-in queries are varied and read naturally', () => {
  const random = seeded(11)
  const queries = Array.from({ length: 600 }, () => localQuery(random, NOW))
  for (const q of queries) {
    assert.ok(q.length >= 3 && q.length <= 90, q)
    assert.doesNotMatch(q, /[{}]|\s{2}|^\s|\s$/, q)
  }
  assert.ok(new Set(queries).size > 450, `only ${new Set(queries).size} distinct`)
  const share = (re: RegExp) => queries.filter((q) => re.test(q)).length
  assert.ok(share(/^how to /) > 30, 'how to ...')
  assert.ok(share(/ vs /) > 10, '... vs ...')
  assert.ok(share(/^best .* 2026$/) > 1, 'best ... 2026')
  assert.ok(share(/^what is /) > 3, 'what is ...')
  assert.ok(share(/ recipe$/) > 5, '... recipe')
  assert.ok(share(/^(why|how|what) /) > 100, 'questions')
  // The year follows the clock.
  assert.match(localQuery(() => 0.2, new Date(2027, 0, 2)), /./)
  const products = Array.from({ length: 400 }, () => localQuery(random, new Date(2027, 0, 2))).filter((q) => /^best .* \d{4}$/.test(q))
  assert.ok(products.length > 0 && products.every((q) => q.endsWith('2027')))
})

test('topics stay neutral', () => {
  const words = [
    ...Object.values(QUERY_POOLS).flatMap((p) => [...p.items, ...p.forms]), ...QUERY_PAIRS.flat(), ...QUESTIONS,
  ].join(' | ')
  assert.doesNotMatch(words, /\b(politics?|political|elections?|president|religio\w*|church|god|sex\w*|drugs?|weed|guns?|wars?|covid|vaccines?|cancer|diets?|weight loss|casinos?|gambl\w*|bet|betting|crypto|cryptocurrency|bitcoin|stocks?|loans?|debt|lawsuits?|news)\b/i)
})

test('suggestion seeds are topics or the start of a query', () => {
  const random = seeded(5)
  const seeds = Array.from({ length: 300 }, () => seedTopic(random))
  for (const s of seeds) assert.ok(s.length >= 3 && !/[{}]/.test(s), s)
  assert.ok(seeds.some((s) => s.startsWith('how to ')))
  assert.ok(seeds.some((s) => s.startsWith('best ')))
  assert.ok(seeds.some((s) => s.endsWith(' vs')))
  assert.ok(new Set(seeds).size > 120)
})

test('suggestions drop the seed and links', () => {
  assert.deepEqual(parseBingSuggest(['how to fold', ['how to fold', 'how to fold a fitted sheet', 'www.fold.com']], 'how to fold '),
    ['how to fold a fitted sheet'])
})

test('a failing source rests 30 s, doubling to 5 minutes', () => {
  assert.equal(sourceCooldownMs(0), 0)
  assert.equal(sourceCooldownMs(1), 30_000)
  assert.equal(sourceCooldownMs(2), 60_000)
  assert.equal(sourceCooldownMs(3), 120_000)
  assert.equal(sourceCooldownMs(4), 240_000)
  assert.equal(sourceCooldownMs(5), SOURCE_COOLDOWN_MAX_MS)
  assert.equal(sourceCooldownMs(40), SOURCE_COOLDOWN_MAX_MS)
  const c = new SourceCooldowns()
  assert.ok(c.ready('facts', 0))
  assert.equal(c.failed('facts', 1000), 30_000)
  assert.ok(!c.ready('facts', 30_999))
  assert.ok(c.ready('facts', 31_000))
  assert.ok(c.ready('wikipedia', 1000), 'one source resting does not touch another')
  assert.equal(c.failed('facts', 31_000), 60_000)
  c.succeeded('facts')
  assert.ok(c.ready('facts', 31_001))
  assert.equal(c.failed('facts', 40_000), 30_000, 'a success starts the count over')
})

test('a search is confirmed by its results URL', () => {
  assert.equal(resultsQuery('https://www.bing.com/search?q=black+holes&form=QBRE'), 'black holes')
  assert.ok(isResultsFor('https://www.bing.com/search?q=Black%20Holes&form=QBLH', ' black  holes'))
  assert.ok(isResultsFor('https://cn.bing.com/search?q=tea+vs+coffee', 'tea vs coffee'))
  assert.ok(isResultsFor('https://bing.com/search?q=a%26b', 'a&b'))
  assert.ok(!isResultsFor('https://www.bing.com/search?q=tea', 'tea vs coffee'))
  assert.ok(!isResultsFor('https://www.bing.com/images/search?q=tea', 'tea'))
  assert.ok(!isResultsFor('https://rewards.bing.com/search?q=tea', 'tea'))
  assert.ok(!isResultsFor('http://www.bing.com/search?q=tea', 'tea'))
  assert.ok(!isResultsFor('https://www.bing.com.example.org/search?q=tea', 'tea'))
  assert.ok(!isResultsFor('https://www.bing.com/', 'tea'))
  assert.ok(!isResultsFor(undefined, 'tea'))
  assert.ok(!isResultsFor('not a url', 'tea'))
})

test('a fact becomes its first sentence, shortened like a search', () => {
  assert.equal(firstSentence('Dr. Seuss wrote Green Eggs and Ham on a bet. It used 50 words.'), 'Dr. Seuss wrote Green Eggs and Ham on a bet')
  assert.equal(firstSentence('The U.S. has 50 states. More text.'), 'The U.S. has 50 states')
  assert.equal(firstSentence('J. K. Rowling was born in 1965! Yes.'), 'J. K. Rowling was born in 1965')
  assert.equal(firstSentence('Pi is about 3.14159 and never ends'), 'Pi is about 3.14159 and never ends')
  assert.equal(shortenSentence('In 1878, the first telephone directory was issued in New Haven, Connecticut and it had only fifty names'),
    'In 1878, the first telephone directory was issued in New Haven')
  assert.equal(shortenSentence('Butterflies taste with their feet and also smell with the antennae that they have on top of the'),
    'Butterflies taste with their feet and also smell with the antennae')
  assert.equal(parseFact({ text: 'Did you know that honey never spoils? Tombs held edible honey.' }), 'honey never spoils')
  assert.equal(parseFact({ text: 'It`s impossible to hum while holding your nose.' }), "It's impossible to hum while holding your nose")
  assert.equal(parseFact({ text: '"A shrimp\'s heart is in its head."' }), "A shrimp's heart is in its head")
  assert.equal(parseFact({ text: 'Mt. Everest grows about 4 millimeters every year.' }), 'Mt. Everest grows about 4 millimeters every year')
  assert.equal(parseFact({ text: 'Read more at https://example.com today.' }), null)
  assert.equal(parseFact({ text: 'Too short.' }), null)
  assert.equal(parseFact({ text: 42 }), null)
})

test('wikipedia titles read as topics', () => {
  assert.equal(parseWikipedia({ type: 'standard', title: 'Ada_Lovelace' }), 'Ada Lovelace')
  assert.equal(parseWikipedia({ title: 'x', titles: { normalized: 'Mercury (planet)' } }), 'Mercury planet')
  assert.equal(parseWikipedia({ type: 'disambiguation', title: 'Mercury' }), null)
})
