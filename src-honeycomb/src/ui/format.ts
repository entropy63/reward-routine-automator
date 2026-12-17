// Text formatting shared by the popup and the dashboard. Pure: no DOM, no
// chrome.*; the tests import it directly.

export function points(n: number): string {
  return n.toLocaleString('en-US')
}

export function signed(n: number): string {
  return n > 0 ? `+${points(n)}` : n < 0 ? `\u2212${points(-n)}` : '0'
}

export function relativeTime(at: number, now = Date.now()): string {
  const s = Math.round((now - at) / 1000)
  if (s < 45) return 'just now'
  const m = Math.round(s / 60)
  if (m < 60) return `${m} min ago`
  const hr = Math.round(m / 60)
  if (hr < 24) return `${hr} h ago`
  const d = Math.round(hr / 24)
  return d === 1 ? 'yesterday' : `${d} days ago`
}

export function clockTime(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

// Elapsed time as a stopwatch: 0:07, 4:05, 1:02:03.
export function stopwatch(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  const ss = String(s).padStart(2, '0')
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`
}

// A run's length in words: "under a minute", "6 min", "1 h 12 min".
export function duration(ms: number): string {
  const min = Math.round(ms / 60000)
  if (min < 1) return 'under a minute'
  if (min < 60) return `${min} min`
  const h = Math.floor(min / 60)
  const rest = min % 60
  return rest ? `${h} h ${rest} min` : `${h} h`
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']

// "2026-12-03" -> "Dec 3"
export function shortDay(day: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day)
  if (!m) return day
  return `${MONTHS[Number(m[2]) - 1]} ${Number(m[3])}`
}

export function dayKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

// Heading for a group of log entries: "Today", "Yesterday", "Mon, Dec 15".
export function dayHeading(at: number, now = new Date()): string {
  const day = dayKey(new Date(at))
  if (day === dayKey(now)) return 'Today'
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  if (day === dayKey(y)) return 'Yesterday'
  const d = new Date(at)
  return `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`
}

// The date `days` from `from`, as "Dec 26".
export function dayAfter(days: number, from = new Date()): string {
  const d = new Date(from)
  d.setDate(d.getDate() + days)
  return `${MONTHS[d.getMonth()]} ${d.getDate()}`
}

export type MedalTone = 'gold' | 'silver' | 'bronze' | 'platinum' | 'member'

export function medalTone(membership: string | null | undefined): MedalTone {
  const v = String(membership ?? '').toLowerCase()
  if (v.includes('platinum') || v.includes('diamond')) return 'platinum'
  if (v.includes('gold')) return 'gold'
  if (v.includes('silver')) return 'silver'
  if (v.includes('bronze')) return 'bronze'
  return 'member'
}

export function plural(n: number, one: string, many = `${one}s`): string {
  return `${points(n)} ${n === 1 ? one : many}`
}
