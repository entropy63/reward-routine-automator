// Points per day: one bar per calendar day over the last 30, drawn at the
// container's real pixel width so labels stay crisp. A day without a
// recorded balance is an empty slot; the next recorded day carries the gain
// since the last record and says so. Drops (redemptions) sit below the axis.
// Hover, focus and the arrow keys read any day aloud.

import type { HistoryPoint } from '../shared/storage.ts'
import { localDayKey } from '../core/verdicts.ts'
import { h, setText, svg } from './dom.ts'
import { points, shortDay, signed } from './format.ts'

export interface ChartDay {
  day: string
  gain: number | null // null: no balance recorded that day
  since: string | null // the previous record, when it is not the day before
}

// The last `count` calendar days ending today, each with its recorded gain.
export function chartDays(history: HistoryPoint[], count = 30, now = new Date()): ChartDay[] {
  const byDay = new Map(history.map((p, i) => [p.day, i]))
  const out: ChartDay[] = []
  for (let back = count - 1; back >= 0; back--) {
    const d = new Date(now)
    d.setDate(d.getDate() - back)
    const day = localDayKey(d)
    const i = byDay.get(day)
    if (i == null || i === 0) {
      out.push({ day, gain: null, since: null })
      continue
    }
    const prev = history[i - 1]
    const before = new Date(d)
    before.setDate(before.getDate() - 1)
    out.push({ day, gain: history[i].points - prev.points, since: prev.day === localDayKey(before) ? null : prev.day })
  }
  return out
}

// 1, 2, 2.5 or 5 times a power of ten, at or above `value`.
export function niceMax(value: number): number {
  if (value <= 0) return 10
  const p = 10 ** Math.floor(Math.log10(value))
  for (const m of [1, 2, 2.5, 5, 10]) if (m * p >= value) return m * p
  return 10 * p
}

const H = 210
const PAD = { top: 14, right: 8, bottom: 26, left: 44 }

export class HistoryChart {
  readonly el: HTMLElement
  private plot = h('div', { class: 'chart-plot' })
  private tip = h('div', { class: 'chart-tip', 'aria-hidden': 'true', hidden: true })
  private readout = h('p', { class: 'visually-hidden', 'aria-live': 'polite' })
  private summary = h('p', { class: 'chart-summary' })
  private days: ChartDay[] = []
  private selected: number | null = null
  private width = 0
  private bars: SVGElement[] = []
  private observer: ResizeObserver
  private frame: HTMLElement

  constructor() {
    this.frame = h('div', {
      class: 'chart-frame', tabindex: 0, role: 'group',
      'aria-label': 'Points per day for the last 30 days. Use the left and right arrow keys to read each day.',
      onkeydown: (e: KeyboardEvent) => this.key(e),
      onfocus: () => { if (this.selected == null) this.select(this.lastIndex(), true) },
      onblur: () => this.select(null, false),
      onpointermove: (e: PointerEvent) => this.pointer(e),
      onpointerleave: () => { if (document.activeElement !== this.frame) this.select(null, false) },
    }, this.plot, this.tip)
    this.el = h('div', { class: 'chart' }, this.summary, this.frame, this.readout)
    let frame = 0
    this.observer = new ResizeObserver(() => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const w = Math.round(this.plot.clientWidth)
        if (w && w !== this.width) { this.width = w; this.draw() }
      })
    })
    this.observer.observe(this.plot)
  }

  update(history: HistoryPoint[]): void {
    this.days = chartDays(history)
    const recorded = this.days.filter((d) => d.gain != null)
    const gains = recorded.map((d) => d.gain!).filter((g) => g > 0)
    // Nothing to draw until two days have a balance: say so instead of
    // showing an empty, focusable plot.
    this.frame.hidden = recorded.length === 0
    if (recorded.length < 2) {
      setText(this.summary, 'The chart fills in as the routine reads your balance on different days.')
    } else {
      const total = gains.reduce((a, b) => a + b, 0)
      const best = recorded.reduce((a, b) => (b.gain! > a.gain! ? b : a))
      setText(this.summary, `${signed(total)} points earned in 30 days. Best day ${signed(best.gain!)} on ${shortDay(best.day)}.`)
    }
    this.width = Math.round(this.plot.clientWidth) || this.width
    this.draw()
  }

  private lastIndex(): number {
    for (let i = this.days.length - 1; i >= 0; i--) if (this.days[i].gain != null) return i
    return this.days.length - 1
  }

  private draw(): void {
    const W = Math.max(240, this.width || 600)
    const plotW = W - PAD.left - PAD.right
    const plotH = H - PAD.top - PAD.bottom
    const base = PAD.top + plotH
    const ups = this.days.map((d) => Math.max(0, d.gain ?? 0))
    const max = niceMax(Math.max(...ups))
    const slot = plotW / this.days.length
    const barW = Math.max(3, Math.min(22, slot * 0.66))
    const y = (v: number) => base - (v / max) * (plotH - 10)
    const root = svg('svg', { width: W, height: H, viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': this.summary.textContent ?? '' })

    for (const v of [0, max / 2, max]) {
      root.append(svg('line', { x1: PAD.left, x2: W - PAD.right, y1: y(v), y2: y(v), class: v === 0 ? 'axis' : 'grid' }))
      const label = svg('text', { x: PAD.left - 8, y: y(v) + 4, 'text-anchor': 'end', class: 'tick' })
      label.textContent = points(Math.round(v))
      root.append(label)
    }
    const every = Math.ceil(this.days.length / Math.max(2, Math.floor(plotW / 70)))
    this.days.forEach((d, i) => {
      if ((this.days.length - 1 - i) % every !== 0) return
      // A label too close to the right edge is right-aligned instead of centred.
      const cx = PAD.left + slot * (i + 0.5)
      const edge = cx + 24 > W
      const t = svg('text', { x: edge ? W - 1 : cx, y: H - 6, 'text-anchor': edge ? 'end' : 'middle', class: 'tick' })
      t.textContent = shortDay(d.day)
      root.append(t)
    })

    const today = localDayKey()
    this.bars = this.days.map((d, i) => {
      const x = PAD.left + slot * i + (slot - barW) / 2
      const cls = `bar-day${d.day === today ? ' today' : ''}${d.gain != null && d.gain < 0 ? ' drop' : ''}${d.gain == null ? ' none' : ''}`
      if (d.gain == null) return svg('rect', { x: x + barW / 2 - 1, y: base - 1, width: 2, height: 2, class: cls })
      if (d.gain < 0) return svg('rect', { x, y: base + 2, width: barW, height: 7, rx: 1.5, class: cls })
      const top = y(d.gain)
      return svg('rect', { x, y: top, width: barW, height: Math.max(2, base - top), rx: Math.min(3, barW / 3), class: cls })
    })
    root.append(...this.bars)
    this.plot.replaceChildren(root)
    if (this.selected != null) this.select(this.selected, false)
  }

  private describe(d: ChartDay): [string, string] {
    const today = d.day === localDayKey()
    if (d.gain == null) return [today ? 'Today' : shortDay(d.day), 'No balance recorded']
    const what = d.gain < 0 ? `${signed(d.gain)} points (redeemed or adjusted)` : `${signed(d.gain)} points${today ? ' so far' : ''}`
    return [today ? `Today, ${shortDay(d.day)}` : shortDay(d.day), d.since ? `${what} since ${shortDay(d.since)}` : what]
  }

  private select(i: number | null, announce: boolean): void {
    this.bars.forEach((b, j) => b.classList.toggle('active', j === i))
    this.selected = i
    if (i == null || !this.days[i]) {
      this.tip.hidden = true
      return
    }
    const [day, value] = this.describe(this.days[i])
    this.tip.replaceChildren(h('span', { class: 'chart-tip-day' }, day), h('span', { class: 'chart-tip-value' }, value))
    this.tip.hidden = false
    const slot = (this.width - PAD.left - PAD.right) / this.days.length
    const x = PAD.left + slot * (i + 0.5)
    this.tip.style.left = `${Math.min(Math.max(x, 70), this.width - 70)}px`
    if (announce) setText(this.readout, `${day}: ${value}`)
  }

  private pointer(e: PointerEvent): void {
    const rect = this.plot.getBoundingClientRect()
    const slot = (rect.width - PAD.left - PAD.right) / this.days.length
    const i = Math.floor((e.clientX - rect.left - PAD.left) / slot)
    this.select(i >= 0 && i < this.days.length ? i : null, false)
  }

  private key(e: KeyboardEvent): void {
    const n = this.days.length
    const at = this.selected ?? this.lastIndex()
    const next = e.key === 'ArrowLeft' ? Math.max(0, at - 1)
      : e.key === 'ArrowRight' ? Math.min(n - 1, at + 1)
        : e.key === 'Home' ? 0
          : e.key === 'End' ? n - 1
            : null
    if (next == null) {
      if (e.key === 'Escape') this.select(null, false)
      return
    }
    e.preventDefault()
    this.select(next, true)
  }
}
