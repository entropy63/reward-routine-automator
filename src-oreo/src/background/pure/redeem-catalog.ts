// Pure logic for the redeem browser and the optional Bing goal sync. No
// chrome.*, no DOM: the injected readers hand over plain strings, and this
// file turns them into items, verdicts and sync decisions, so all of it is
// unit-tested against fixture snippets modelled on the live scan
// (gingerbread-upgrade/live-scan-notes.md, region /sa/, 2026-12-21).
//
// Nothing here hard-codes a region, a currency or an item: card text is
// "<title> <pts> pts [<N> to go]" and the sku is the digits in the href.

export type CatalogCategory = 'featured' | 'shop' | 'donate' | 'win'

// One card of the /redeem catalog. `points` is the card's own price (null if
// it printed none), `toGo` the page's "N to go" when the card showed one.
export interface CatalogItem {
  title: string
  points: number | null
  toGo: number | null
  category: CatalogCategory
  // `true` normal card, `false` explicitly disabled/sold out markup.
  available: boolean
  // Site-relative link (path + query). Skus carry digits; donate and
  // sweepstakes cards carry no sku and are keyed by their full href.
  href: string
  sku: string
  // When this card was last on a page we read (ms). Lets an incomplete read keep
  // the cards it missed, without keeping retired ones forever.
  seenAt?: number
}

// One selectable value of an item ("50 SAR", "1000 Coins") read off the item
// page by clicking each value button (selection only).
export interface SkuValue {
  label: string
  points: number | null
  available: boolean
  sku: string
  href: string
}

export interface SkuDetail {
  at: number
  title: string
  values: SkuValue[]
  // The reader version that wrote this. Older entries can hold one value of
  // many (the 6.12.0-8.1.0 readers), so they are read again.
  v?: number
  // The page showed more value buttons than were read.
  partial?: boolean
}

export const DETAIL_VERSION = 2
// A cached item detail is trusted this long; Refresh bypasses it.
export const DETAIL_TTL_MS = 30 * 60 * 1000

export function detailFresh(detail: SkuDetail | null | undefined, now: number): boolean {
  return !!detail && detail.v === DETAIL_VERSION && !detail.partial && now - detail.at < DETAIL_TTL_MS
}

export const pricedCount = (values: readonly { points: number | null }[] | null | undefined): number =>
  (values || []).filter((v) => v.points != null).length

export interface RedeemCatalogDoc {
  at: number
  items: CatalogItem[]
  details: Record<string, SkuDetail>
}

// ---------- parsing ----------

// Arabic-Indic and Persian digits → ASCII, so the same parser serves an
// Arabic session. Separators (',', '.', '٬', '٫', spaces) are dropped: point
// totals are whole numbers.
export function parsePtsText(text: unknown): number | null {
  if (typeof text !== 'string') return null
  const ascii = text
    .replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[\u06f0-\u06f9]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
  const m = /\d[\d,.\u066c\u066b\s]*/.exec(ascii)
  if (!m) return null
  const n = Number(m[0].replace(/[^\d]/g, ''))
  return Number.isFinite(n) ? n : null
}

export function skuFromHref(href: unknown): string {
  const m = /\/redeem\/sku\/(\d+)/.exec(String(href || ''))
  return m ? m[1] : ''
}

// "<title> <pts> pts [<N> to go]". English and Arabic unit words. The title
// is matched lazily so a number inside it ("50 SAR") is not mistaken for the
// price: the price is the number directly before the pts unit. The unit is
// followed by (?![a-z]), not \\b: an anchor's textContent glues the pieces
// together ("13,400pts3,433 to go"), and \\b finds no boundary between "s" and
// "3" — which silently dropped every card that has a "to go" line (6.12.0).
const NUM = '[\\d\\u0660-\\u0669\\u06f0-\\u06f9][\\d\\u0660-\\u0669\\u06f0-\\u06f9,.\\u066c\\u066b]*'
const CARD_RE = new RegExp(`^(.*?)\\s*(${NUM})\\s*(?:pts?|points?|نقطة|نقاط)(?![a-z])\\s*(?:(${NUM})\\s*(?:to go|متبقي|المتبقية))?\\s*$`, 'i')
// The same card with a badge after the price ("... 13,400 pts Out of stock").
// Tried second, so a clean card never changes how it parses.
const CARD_LOOSE_RE = new RegExp(CARD_RE.source.replace('\\s*$', '.*$'), 'i')
const LEADING_BADGE = /^(?:out of stock|sold out|غير متوفر|نفد)\s*/i
export function parseCardText(raw: unknown): { title: string; points: number; toGo: number | null } | null {
  const text = String(raw || '').replace(/\s+/g, ' ').trim().replace(LEADING_BADGE, '')
  const m = CARD_RE.exec(text) || CARD_LOOSE_RE.exec(text)
  if (!m || !m[1].trim()) return null
  const points = parsePtsText(m[2])
  if (points == null) return null
  return { title: m[1].trim(), points, toGo: m[3] ? parsePtsText(m[3]) : null }
}

// Path + query only, so a stored href survives a host change and compares
// equal however the anchor was written.
function relativeHref(href: string): string {
  try {
    const u = new URL(href, 'https://rewards.bing.com/')
    return u.pathname + u.search
  } catch {
    return href
  }
}

export function buildItem(input: { text: string; href: string; category: CatalogCategory; disabled: boolean }): CatalogItem | null {
  const href = relativeHref(String(input.href || ''))
  // A real card links to an item (sku) or carries a cause/sweepstake id; the
  // section roots (/redeem, /redeem/sa/shop) are navigation, not cards.
  const isCard = /\/redeem\/sku\/\d+/.test(href) || /[?&](causeId|id|sweepstakeId)=/i.test(href) || /\/redeem\/[^/]+\/win\/[^/?]+/.test(href)
  if (!isCard) return null
  const parsed = parseCardText(input.text)
  if (!parsed) return null
  return {
    title: parsed.title, points: parsed.points, toGo: parsed.toGo,
    category: input.category, available: !input.disabled, href, sku: skuFromHref(href),
  }
}

// ---------- merging ----------

const CATEGORY_RANK: Record<CatalogCategory, number> = { featured: 0, shop: 1, donate: 1, win: 1 }
const keyOf = (item: CatalogItem): string => item.sku || item.href

// The Featured strip repeats cards that also sit in their own section, and a
// carousel can repeat a card twice. One entry per sku (or href): the more
// specific category wins, a priced copy beats an unpriced one, order of first
// sight is kept.
export function mergeItems(items: CatalogItem[]): CatalogItem[] {
  const out = new Map<string, CatalogItem>()
  for (const item of items) {
    const key = keyOf(item)
    const prev = out.get(key)
    if (!prev) { out.set(key, item); continue }
    const better = item.points != null && prev.points == null
    const morespecific = CATEGORY_RANK[item.category] > CATEGORY_RANK[prev.category]
    out.set(key, {
      ...(better ? item : prev),
      category: morespecific ? item.category : prev.category,
      toGo: prev.toGo ?? item.toGo,
      available: prev.available && item.available,
    })
  }
  return [...out.values()]
}

// A hidden tab can stop filling a lazy list early. Such a read adds to the
// stored list instead of replacing it; a card not seen for 14 days is dropped.
export const CATALOG_KEEP_MS = 14 * 24 * 60 * 60 * 1000
export function keepMissed(read: CatalogItem[], prev: RedeemCatalogDoc, incomplete: boolean, now: number): CatalogItem[] {
  const out = read.map((i) => ({ ...i, seenAt: now }))
  if (!incomplete) return out
  const have = new Set(read.map(keyOf))
  for (const item of prev.items) {
    const seenAt = item.seenAt ?? prev.at
    if (!have.has(keyOf(item)) && now - seenAt < CATALOG_KEEP_MS) out.push({ ...item, seenAt })
  }
  return out
}

// ---------- affordability ----------

export type AffordState = 'afford' | 'short' | 'soldout' | 'unknown'
export function affordVerdict(balance: number | null, price: number | null, available: boolean | null): { state: AffordState; needs: number | null } {
  if (available === false) return { state: 'soldout', needs: 0 }
  if (balance == null || price == null) return { state: 'unknown', needs: null }
  if (balance >= price) return { state: 'afford', needs: 0 }
  return { state: 'short', needs: price - balance }
}

// "50 SAR Gift Card" → "50 SAR": the value part of a card title, for lists
// that show only the amount. Falls back to the title.
export function valueLabelFromTitle(title: string): string {
  const m = /(\d[\d.,]*\s*[A-Za-z]{2,4})\b/.exec(title)
  return m ? m[1].replace(/\s+/g, ' ') : title
}

export function searchItems(items: CatalogItem[], query: string): CatalogItem[] {
  const q = normalize(query)
  if (!q) return items
  return items.filter((i) => normalize(`${i.title} ${i.category}`).includes(q))
}

// ---------- goal ----------

const normalize = (s: string): string => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '')

export function goalSig(title: string, label: string): string {
  return normalize(`${title} ${label}`)
}

// The dashboard's goal card: "Your goal: <title> <N> to go". The title may
// hold digits ("1000 Coins"); only the trailing "N to go" is the remainder.
// A reached goal has no "to go" text.
export function parseGoalText(raw: unknown): { title: string; toGo: number | null } | null {
  const text = String(raw || '').replace(/\s+/g, ' ').trim()
  const m = /your\s+(?:rewards\s+)?goal\s*:?\s*(.+)$/i.exec(text)
  if (!m) return null
  let rest = m[1].trim()
  let toGo: number | null = null
  const t = new RegExp(`\\s*(${NUM})\\s*to go.*$`, 'i').exec(rest)
  if (t) { toGo = parsePtsText(t[1]); rest = rest.slice(0, t.index).trim() }
  return rest ? { title: rest, toGo } : null
}

export function findCatalogMatch(items: CatalogItem[], title: string): CatalogItem | null {
  const t = normalize(title)
  if (!t) return null
  return items.find((i) => normalize(i.title) === t)
    || items.find((i) => { const n = normalize(i.title); return n.includes(t) || t.includes(n) })
    || null
}

export function goalMatches(ext: { title: string; label: string }, bingTitle: string): boolean {
  const b = normalize(bingTitle)
  const t = normalize(ext.title)
  if (!t || !b) return false
  const l = normalize(ext.label)
  return (b.includes(t) || t.includes(b)) && (!l || b.includes(l))
}

export interface GoalSyncState { extSig: string; bingSig: string }

// One decision per stats read. Rules: sync off, a number goal or a failed
// read → keep. Matching → keep (the caller records the signatures). Otherwise
// the newest change wins: if the extension goal changed since the last read
// it stays (and is pushed only by "Set as goal"); else a changed Bing goal is
// adopted. Nothing changed and still different → keep the extension's.
export function decideGoalSync(input: {
  syncOn: boolean
  goalMode: string
  ext: { title: string; label: string }
  bing: { title: string; toGo: number | null } | null
  last: GoalSyncState | null
}): { action: 'keep' | 'adopt'; matches: boolean; extWins: boolean } {
  const keep = { action: 'keep' as const, matches: false, extWins: false }
  if (!input.syncOn || input.goalMode === 'number' || !input.bing) return keep
  if (goalMatches(input.ext, input.bing.title)) return { ...keep, matches: true }
  const extNow = goalSig(input.ext.title, input.ext.label)
  const extChanged = input.last ? extNow !== input.last.extSig : extNow !== ''
  if (extChanged) return { ...keep, extWins: true }
  const bingChanged = !input.last || goalSig(input.bing.title, '') !== input.last.bingSig
  return bingChanged ? { action: 'adopt', matches: false, extWins: false } : keep
}

// ---------- goal settings patches ----------

// The goal settings a "Set as goal" (or an adoption) writes. Titles are
// trimmed to the settings validator's 100-character limit.
export function goalPatch(goal: { title: string; label: string; pts: number; href: string }) {
  return {
    goalMode: 'redeem' as const,
    goalRedeemTitle: goal.title.slice(0, 100),
    goalRedeemLabel: goal.label.slice(0, 100),
    goalRedeemPts: Math.max(0, Math.round(goal.pts)),
    goalRedeemHref: goal.href.length <= 100 ? goal.href : '', // too long to store: no link beats a cut one
  }
}

// What adopting Bing's goal writes: the catalog item when we know it (its own
// price and link), else the title alone with the price derived from the
// balance plus Bing's "N to go" (0 when either is unknown).
export function planAdoption(bing: { title: string; toGo: number | null }, items: CatalogItem[], balance: number | null) {
  const match = findCatalogMatch(items, bing.title)
  if (match) return goalPatch({ title: match.title, label: '', pts: match.points ?? 0, href: match.href })
  const pts = bing.toGo != null && balance != null ? balance + bing.toGo : 0
  return goalPatch({ title: bing.title, label: '', pts, href: '' })
}
