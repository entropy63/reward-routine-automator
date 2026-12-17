// Query text helpers: parsing each source's response, the built-in query
// generator, the per-source failure cooldown, and the results-URL check that
// confirms a search went out. Fetching lives in the worker; everything here
// is pure.

export const MAX_QUERY_LEN = 90
export const RECENT_QUERY_MEMORY = 200

export function trimQuery(text: unknown): string {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim()
  if (clean.length <= MAX_QUERY_LEN) return clean
  const cut = clean.slice(0, MAX_QUERY_LEN)
  const lastSpace = cut.lastIndexOf(' ')
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).trim()
}

const pick = <T>(items: readonly T[], random: () => number): T => items[Math.floor(random() * items.length) % items.length]

// ---- The built-in generator ------------------------------------------------
// Everyday, neutral topics (no news, politics, health or money advice), each
// pool with phrasings that read naturally for every item in it, so the
// queries look like what people type: "how to ...", "... vs ...",
// "best ... 2026", "what is ...", "... recipe", "things to do in ...".

export const QUERY_POOLS = {
  concept: {
    items: ['photosynthesis', 'plate tectonics', 'quantum computing', 'machine learning', 'cloud computing',
      'the greenhouse effect', 'dark matter', 'nuclear fusion', 'carbon dating', 'the doppler effect',
      'bioluminescence', 'continental drift', 'game theory', 'cryptography', 'the fibonacci sequence', 'gravity',
      'the water cycle', 'natural selection', 'erosion', 'magnetism', 'static electricity', 'recursion',
      'the pythagorean theorem', 'probability', 'supply and demand', 'color theory', 'perspective drawing',
      'refraction', 'buoyancy', 'friction', 'entropy', 'relativity', 'object oriented programming', 'compost'],
    forms: ['what is {x}', '{x} explained', '{x} explained simply', 'how does {x} work', 'history of {x}',
      '{x} for beginners', '{x} examples', 'facts about {x}', '{x} definition'],
  },
  nature: {
    items: ['black holes', 'volcanoes', 'earthquakes', 'hurricanes', 'tornadoes', 'rainbows', 'solar eclipses',
      'ocean tides', 'the northern lights', 'glaciers', 'thunderstorms', 'geysers', 'coral reefs', 'sand dunes',
      'meteor showers', 'snowflakes', 'clouds', 'caves', 'waterfalls', 'comets', 'neutron stars', 'tide pools'],
    forms: ['how do {x} form', 'what causes {x}', 'interesting facts about {x}', '{x} explained', 'types of {x}',
      '{x} for kids'],
  },
  hobby: {
    items: ['sourdough baking', 'bird watching', 'rock climbing', 'watercolor painting', 'chess', 'origami',
      'gardening', 'astrophotography', 'woodworking', 'knitting', 'trail running', 'kayaking', 'calligraphy',
      'pottery', 'bouldering', 'film photography', 'beekeeping', 'juggling', 'sketching', 'fly fishing',
      'camping', 'road cycling', 'yoga', 'skateboarding', 'embroidery', 'stargazing', 'geocaching', 'sailing',
      'archery', 'hiking', 'bonsai', 'crochet', 'pickleball', 'tennis', 'piano', 'guitar', 'spanish',
      'japanese', 'speed cubing', 'drone photography', 'snorkeling', 'cross country skiing', 'disc golf'],
    forms: ['{x} for beginners', 'how to get started with {x}', '{x} tips', '{x} tips for beginners',
      'best books about {x}', 'is {x} hard to learn', '{x} equipment list', 'common {x} mistakes', '{x} basics'],
  },
  product: {
    items: ['running shoes', 'noise cancelling headphones', 'espresso machines', 'air fryers', 'mechanical keyboards',
      'hiking boots', 'standing desks', 'robot vacuums', 'cast iron skillets', 'e-readers', 'mirrorless cameras',
      'portable chargers', 'water bottles', 'office chairs', 'rain jackets', 'tents', 'sleeping bags', 'blenders',
      'rice cookers', 'wireless earbuds', 'gaming mice', 'bike helmets', 'backpacks', 'desk lamps', 'board games',
      'kitchen knives', 'yoga mats', 'binoculars', 'telescopes', 'electric kettles', 'french presses',
      'houseplants for low light', 'winter gloves', 'travel pillows', 'monitor arms'],
    forms: ['best {x} {year}', 'best {x} under 100 dollars', '{x} buying guide', 'how to choose {x}', '{x} reviews',
      'are expensive {x} worth it', 'how to clean {x}', '{x} comparison {year}'],
  },
  place: {
    items: ['kyoto', 'iceland', 'patagonia', 'lisbon', 'new zealand', 'banff', 'the scottish highlands', 'yellowstone',
      'vancouver', 'amsterdam', 'the amalfi coast', 'zion national park', 'prague', 'seoul', 'cape town',
      'quebec city', 'the grand canyon', 'copenhagen', 'tasmania', 'the swiss alps', 'acadia national park',
      'vienna', 'barcelona', 'singapore', 'hokkaido', 'the lake district', 'santorini', 'yosemite', 'edinburgh'],
    forms: ['things to do in {x}', '{x} travel guide', 'best time to visit {x}', '{x} weather in {month}',
      'how many days in {x}', '{x} itinerary', 'what to pack for {x}', 'hidden gems in {x}', '{x} on a budget'],
  },
  recipe: {
    items: ['banana bread', 'chicken curry', 'vegetable soup', 'pancakes', 'lasagna', 'guacamole', 'french toast',
      'fried rice', 'chili', 'apple pie', 'pad thai', 'hummus', 'focaccia', 'ramen', 'shakshuka', 'lemon bars',
      'tomato sauce', 'granola', 'mac and cheese', 'pizza dough', 'risotto', 'tacos', 'cornbread', 'oatmeal cookies',
      'minestrone', 'falafel', 'cinnamon rolls', 'stir fry', 'pesto', 'baked salmon'],
    forms: ['{x} recipe', 'easy {x} recipe', 'how to make {x}', 'how to make {x} at home', 'best {x} recipe',
      '{x} from scratch', 'what to serve with {x}', 'can you freeze {x}', 'how long does {x} keep in the fridge'],
  },
  task: {
    items: ['fold a fitted sheet', 'change a bike tire', 'clean a cast iron pan', 'remove a stripped screw',
      'unclog a drain', 'hang a picture frame', 'patch a hole in drywall', 'sharpen a kitchen knife',
      'grow tomatoes indoors', 'brew pour over coffee', 'tie a bowline knot', 'descale a kettle', 'propagate a pothos',
      'iron a dress shirt', 'remove rust from tools', 'clean grout', 'wrap a gift neatly', 'start a compost bin',
      'repot a snake plant', 'organize a closet', 'paint a room', 'fix a squeaky door', 'clean a keyboard',
      'make cold brew', 'boil an egg', 'cook rice on the stove', 'clean a microwave', 'remove a wine stain',
      'take a screenshot on windows', 'speed up a slow laptop', 'back up a phone', 'learn touch typing',
      'tie a tie', 'check tire pressure', 'clean white sneakers', 'get rid of fruit flies', 'keep basil alive',
      'store fresh herbs', 'ripen an avocado'],
    forms: ['how to {x}', 'easiest way to {x}', 'best way to {x}', 'how to {x} step by step', 'how to {x} quickly'],
  },
} as const

export const QUERY_PAIRS: readonly (readonly [string, string])[] = [
  ['tea', 'coffee'], ['kindle', 'kobo'], ['road bike', 'gravel bike'], ['induction', 'gas stove'],
  ['laminate', 'vinyl plank flooring'], ['latte', 'cappuccino'], ['alligator', 'crocodile'], ['frog', 'toad'],
  ['baking soda', 'baking powder'], ['weather', 'climate'], ['asteroid', 'comet'], ['jam', 'jelly'], ['ssd', 'hdd'],
  ['oled', 'qled'], ['acrylic', 'oil paint'], ['ukulele', 'guitar'], ['rabbit', 'hare'], ['butterfly', 'moth'],
  ['python', 'javascript'], ['canoe', 'kayak'], ['seal', 'sea lion'], ['macaron', 'macaroon'], ['typhoon', 'hurricane'],
  ['dolphin', 'porpoise'], ['emu', 'ostrich'], ['sweet potato', 'yam'], ['espresso', 'drip coffee'],
  ['mountain bike', 'hybrid bike'], ['air fryer', 'convection oven'], ['watercolor', 'gouache'], ['linux', 'windows'],
  ['wifi 6', 'wifi 7'], ['cheetah', 'leopard'], ['crocheting', 'knitting'], ['plateau', 'mesa'],
]
const PAIR_FORMS = ['{a} vs {b}', 'difference between {a} and {b}', '{a} or {b}', '{a} vs {b} which is better']

export const QUESTIONS: readonly string[] = [
  'why is the sky blue', 'how far away is the moon', 'why do cats purr', 'how do bees make honey',
  'how tall is mount everest', 'why do leaves change color in the fall', 'how deep is the mariana trench',
  'what is the largest desert in the world', 'how do airplanes stay in the air', 'why is the ocean salty',
  'how long do tortoises live', 'how fast is the speed of light', 'how are rainbows formed', 'why do we have leap years',
  'how does a compass work', 'what is the tallest tree in the world', 'how many moons does jupiter have',
  'why do onions make you cry', 'why do birds migrate', 'how do fireflies glow', 'why is mars red', 'how hot is the sun',
  'how old is the universe', 'how do whales sleep', 'what is the longest river in the world',
  'how many time zones are there', 'why does bread rise', 'how does a microwave heat food', 'why do stars twinkle',
  'what is the smallest country in the world', 'how do octopuses change color', 'how do magnets work',
  'why do cats knead', 'how big is the pacific ocean', 'how long does light from the sun take to reach earth',
]

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october',
  'november', 'december']

type PoolName = keyof typeof QUERY_POOLS
// Relative weights: how-to tasks, hobbies, recipes and products are what
// people search most.
const KINDS: readonly (readonly [PoolName | 'pair' | 'question', number])[] = [
  ['task', 3], ['hobby', 3], ['recipe', 2], ['product', 2], ['concept', 2], ['place', 2], ['nature', 1],
  ['pair', 2], ['question', 2],
]

function pickKind(random: () => number): PoolName | 'pair' | 'question' {
  const total = KINDS.reduce((sum, [, w]) => sum + w, 0)
  let r = random() * total
  for (const [kind, w] of KINDS) {
    if ((r -= w) < 0) return kind
  }
  return KINDS[KINDS.length - 1][0]
}

function fill(form: string, values: Record<string, string>): string {
  return form.replace(/\{(\w+)\}/g, (_, name: string) => values[name] ?? '').replace(/\s+/g, ' ').trim()
}

export function localQuery(random: () => number = Math.random, now: Date = new Date()): string {
  const kind = pickKind(random)
  if (kind === 'question') return pick(QUESTIONS, random)
  if (kind === 'pair') {
    const [a, b] = random() < 0.5 ? pick(QUERY_PAIRS, random) : [...pick(QUERY_PAIRS, random)].reverse()
    return fill(pick(PAIR_FORMS, random), { a, b })
  }
  const pool = QUERY_POOLS[kind]
  return trimQuery(fill(pick(pool.forms, random), {
    x: pick(pool.items, random),
    year: String(now.getFullYear()),
    month: pick(MONTHS, random),
  }))
}

// A seed for Bing's suggestions: a topic, or the start of a natural query
// ("how to fold", "best tents", "things to do in kyoto") for Bing to finish.
export function seedTopic(random: () => number = Math.random): string {
  const kind = pickKind(random)
  switch (kind) {
    case 'question':
    case 'nature':
      return pick(QUERY_POOLS.nature.items, random)
    case 'pair':
      return `${pick(QUERY_PAIRS, random)[0]} vs`
    case 'task': {
      const words = pick(QUERY_POOLS.task.items, random).split(' ')
      return `how to ${words.slice(0, random() < 0.5 ? 1 : 2).join(' ')}`
    }
    case 'product':
      return `best ${pick(QUERY_POOLS.product.items, random)}`
    case 'recipe':
      return random() < 0.5 ? `${pick(QUERY_POOLS.recipe.items, random)} recipe` : `how to make ${pick(QUERY_POOLS.recipe.items, random)}`
    case 'place':
      return random() < 0.5 ? pick(QUERY_POOLS.place.items, random) : `things to do in ${pick(QUERY_POOLS.place.items, random)}`
    case 'concept':
      return random() < 0.5 ? pick(QUERY_POOLS.concept.items, random) : `what is ${pick(QUERY_POOLS.concept.items, random)}`
    case 'hobby':
      return pick(QUERY_POOLS.hobby.items, random)
  }
}

// ---- Source responses -------------------------------------------------------

// api.bing.com/osjson.aspx answers ["seed", ["suggestion", ...]].
export function parseBingSuggest(json: unknown, seed: string): string[] {
  if (!Array.isArray(json) || !Array.isArray(json[1])) return []
  const lowerSeed = seed.trim().toLowerCase()
  return (json[1] as unknown[])
    .map(trimQuery)
    .filter((q) => q.length >= 3 && q.toLowerCase() !== lowerSeed && !/https?:|www\./i.test(q))
}

// Wikipedia's random summary: { type, title, titles: { normalized } }. A
// disambiguation page is a list, not a topic.
export function parseWikipedia(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const page = json as { type?: unknown; title?: unknown; titles?: { normalized?: unknown } }
  if (page.type === 'disambiguation') return null
  const raw = page.titles?.normalized ?? page.title
  const title = trimQuery(String(raw ?? '').replace(/_/g, ' ').replace(/[()]/g, ' '))
  return title.length >= 2 ? title : null
}

// The first sentence of a text. A period after an abbreviation ("Dr.",
// "Mt.", "e.g.") or an initial ("J.", "U.S.") does not end it.
const ABBREVIATION = /(?:^|[\s(])(?:mr|mrs|ms|dr|st|mt|ft|jr|sr|vs|etc|inc|ltd|co|no|approx|est|gen|prof|rev|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.$/i
export function firstSentence(text: string): string {
  const ends = /[.!?;](?=\s|$)/g
  for (let m = ends.exec(text); m; m = ends.exec(text)) {
    const head = text.slice(0, m.index + 1)
    if (m[0] === '.' && (ABBREVIATION.test(head) || /(?:^|[\s.(])[a-z]\.$/i.test(head))) continue
    return text.slice(0, m.index).trim()
  }
  return text.trim()
}

// A long sentence cut the way a person would shorten it for a search box: at
// a comma when one falls late enough, otherwise at a word, without a dangling
// "and"/"the"/"of" at the end.
const DANGLING = /\s+(?:a|an|the|and|or|but|of|in|on|at|to|for|with|by|from|as|that|which|who|is|are|was|were|it|its|their|his|her|than|only)$/i
export function shortenSentence(text: string, max = 70): string {
  let s = text.replace(/\s+/g, ' ').trim()
  if (s.length > max) {
    const cut = s.slice(0, max + 1)
    const comma = cut.lastIndexOf(', ')
    const space = cut.lastIndexOf(' ')
    s = comma >= 25 ? cut.slice(0, comma) : cut.slice(0, space > 20 ? space : max)
  }
  for (let i = 0; i < 5 && DANGLING.test(s); i++) s = s.replace(DANGLING, '')
  return s.replace(/[\s,;:–—-]+$/, '').trim()
}

// uselessfacts.jsph.pl (api/v2/facts/random) answers { text, ... }. A fact is
// a whole sentence; its first sentence, shortened, reads like something a
// person would look up.
export function parseFact(json: unknown): string | null {
  if (!json || typeof json !== 'object') return null
  const text = String((json as { text?: unknown }).text ?? '')
    .replace(/[`´‘’]/g, "'")
    .replace(/["“”]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:did you know|fun fact|fact)\b\s*(?:that\b)?\s*[:,-]?\s*/i, '')
  if (!text || /https?:|www\./i.test(text)) return null
  const q = trimQuery(shortenSentence(firstSentence(text)))
  return q.split(' ').length >= 3 ? q : null
}

// Google Trends RSS titles, without an XML parser (none in a service worker).
export function parseTrendTitles(xml: string): string[] {
  if (xml.length > 2 * 1024 * 1024 || /<!DOCTYPE|<!ENTITY/i.test(xml)) return []
  const decode = (text: string): string =>
    text.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (all, name: string) => {
      if (name[0] === '#') {
        const value = name[1]?.toLowerCase() === 'x' ? parseInt(name.slice(2), 16) : parseInt(name.slice(1), 10)
        return value > 0 && value <= 0x10ffff && !(value >= 0xd800 && value <= 0xdfff) ? String.fromCodePoint(value) : ''
      }
      return ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" } as Record<string, string>)[name.toLowerCase()] || all
    })
  const titles: string[] = []
  for (const item of xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item\s*>/gi)) {
    const title = /<title\b[^>]*>([\s\S]*?)<\/title\s*>/i.exec(item[1])?.[1]
    if (!title) continue
    const cdata = /^\s*<!\[CDATA\[([\s\S]*?)\]\]>\s*$/.exec(title)
    const value = trimQuery(cdata ? cdata[1] : decode(title.replace(/<[^>]*>/g, '')))
    if (value) titles.push(value)
  }
  return [...new Set(titles)]
}

// Google Trends geos, rotated by day so one feed is not fetched every time.
export const TREND_GEOS = ['US', 'GB', 'CA', 'AU'] as const
export function trendGeo(day: Date = new Date()): string {
  const n = Math.floor(day.getTime() / 86_400_000)
  return TREND_GEOS[((n % TREND_GEOS.length) + TREND_GEOS.length) % TREND_GEOS.length]
}

// ---- Failing sources --------------------------------------------------------
// A source that fails (offline, HTTP error, timeout, nothing usable) is
// skipped for 30 s, then 1, 2 and 4 minutes, at most 5, so a dead host costs
// one try per window instead of a 6-second timeout on every search. A success
// clears it.

export const SOURCE_COOLDOWN_BASE_MS = 30_000
export const SOURCE_COOLDOWN_MAX_MS = 5 * 60_000

export function sourceCooldownMs(failures: number): number {
  if (!(failures > 0)) return 0
  return Math.min(SOURCE_COOLDOWN_MAX_MS, SOURCE_COOLDOWN_BASE_MS * 2 ** Math.min(failures - 1, 16))
}

export class SourceCooldowns {
  private readonly state = new Map<string, { failures: number; until: number }>()

  ready(source: string, now: number): boolean {
    return (this.state.get(source)?.until ?? 0) <= now
  }

  // Records a failure; returns how long the source now rests.
  failed(source: string, now: number): number {
    const failures = (this.state.get(source)?.failures ?? 0) + 1
    const rest = sourceCooldownMs(failures)
    this.state.set(source, { failures, until: now + rest })
    return rest
  }

  succeeded(source: string): void {
    this.state.delete(source)
  }
}

// ---- Results URLs ----------------------------------------------------------

// The results URL Bing's own box submits to.
export function bingSearchUrl(query: string): string {
  return `https://www.bing.com/search?q=${encodeURIComponent(trimQuery(query))}&form=QBLH`
}

// The query of a Bing web results page, or null when `url` is not one.
export function resultsQuery(url: string | URL | null | undefined): string | null {
  if (!url) return null
  let u: URL
  try {
    u = new URL(String(url))
  } catch {
    return null
  }
  const host = u.hostname
  const bing = host === 'bing.com' || (host.endsWith('.bing.com') && host !== 'rewards.bing.com')
  if (u.protocol !== 'https:' || !bing || u.pathname !== '/search') return null
  return u.searchParams.get('q')
}

// Whether `url` is the results page for `query`: a search's receipt.
export function isResultsFor(url: string | URL | null | undefined, query: string): boolean {
  const q = resultsQuery(url)
  return q != null && queryKey(q) === queryKey(query)
}

// ---- Recent queries ----------------------------------------------------------

export function queryKey(query: string): string {
  return trimQuery(query).toLowerCase()
}

// First candidate not searched recently, or null when all are repeats.
export function firstFresh(candidates: string[], recent: readonly string[]): string | null {
  const seen = new Set(recent)
  return candidates.find((c) => c && !seen.has(queryKey(c))) ?? null
}

export function rememberQuery(recent: readonly string[], query: string): string[] {
  const key = queryKey(query)
  if (!key) return [...recent]
  return [key, ...recent.filter((q) => q !== key)].slice(0, RECENT_QUERY_MEMORY)
}
