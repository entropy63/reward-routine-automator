// The views both pages share: balance, the comb, streaks, the plan, the live
// run panel, the last run and log lines. Each takes plain storage values.

import { STEP_LABEL } from '../shared/settings.ts'
import type { HistoryPoint, Job, LogEntry, StepStatus } from '../shared/storage.ts'
import type { PlanItem } from '../core/plan.ts'
import { goalForecast, recentPace } from '../core/history.ts'
import { localDayKey, parsePoints, statsAreCurrent } from '../core/verdicts.ts'
import type { CombCell } from './comb.ts'
import { hexPoints, roundedPath, streakPips, streaks } from './comb.ts'
import type { UiState } from './store.ts'
import { h, hidden, icon, progressBar, setProgress, setText, svg, type IconName } from './dom.ts'
import { clockTime, dayAfter, duration, medalTone, points, relativeTime, shortDay, signed, stopwatch } from './format.ts'

// ---- balance -----------------------------------------------------------------

function sentenceCase(text: string): string {
  const t = text.trim().toLowerCase()
  return t.charAt(0).toUpperCase() + t.slice(1)
}

// The change since the previous recorded day, labelled by how far back that is.
function latestGain(history: HistoryPoint[], now = new Date()): { text: string; gain: number } | null {
  if (history.length < 2) return null
  const last = history[history.length - 1]
  const prev = history[history.length - 2]
  if (last.day !== localDayKey(now)) return null
  const gain = last.points - prev.points
  const y = new Date(now)
  y.setDate(y.getDate() - 1)
  const since = prev.day === localDayKey(y) ? 'today' : `since ${shortDay(prev.day)}`
  return { text: `${signed(gain)} ${since}`, gain }
}

export function medal(membership: string): HTMLElement {
  const tone = medalTone(membership)
  return h('span', { class: `medal medal-${tone}`, title: 'Microsoft Rewards membership level' },
    svg('svg', { viewBox: '0 0 12 14', 'aria-hidden': 'true', class: 'medal-hex' },
      svg('path', { d: roundedPath(hexPoints(12, 13.86, 0.6), 2) })),
    sentenceCase(membership))
}

export function balanceView(state: UiState, opts: { goal: boolean } = { goal: true }): HTMLElement {
  const { stats, history, settings } = state
  const balance = parsePoints(stats?.availablePoints)
  const fresh = statsAreCurrent(stats)
  const readAt = stats?.at
  const gain = latestGain(history)
  const pace = recentPace(history)
  const goal = opts.goal ? goalForecast(balance, settings.goalPoints, pace) : null
  return h('div', { class: 'balance' },
    h('div', { class: 'balance-top' },
      h('p', { class: 'balance-figure' },
        h('span', { class: 'figure' }, balance != null ? points(balance) : '\u2014'),
        h('span', { class: 'balance-unit' }, balance != null ? 'points' : 'points not read yet')),
      stats?.membership ? medal(stats.membership) : null),
    h('p', { class: 'balance-meta' },
      gain ? h('span', { class: gain.gain > 0 ? 'gain up' : gain.gain < 0 ? 'gain down' : 'gain' }, gain.text) : null,
      pace ? h('span', null, `about ${points(pace)} a day lately`) : null,
      readAt != null ? h('span', { class: fresh ? undefined : 'stale' }, `${fresh ? 'read' : 'last read'} ${relativeTime(readAt)}`) : null),
    goal ? goalView(goal, settings.goalPoints) : null)
}

function goalView(goal: NonNullable<ReturnType<typeof goalForecast>>, target: number): HTMLElement {
  const reached = goal.remaining === 0
  const forecast = reached
    ? 'Goal reached'
    : goal.days != null
      ? `${points(goal.remaining)} to go, about ${goal.days === 1 ? 'a day' : `${goal.days} days`} (${dayAfter(goal.days)})`
      : `${points(goal.remaining)} to go`
  return h('div', { class: `goal${reached ? ' reached' : ''}` },
    h('div', { class: 'goal-line' },
      h('span', null, h('span', { class: 'figure' }, `${goal.percent}%`), ` of ${points(target)}`),
      h('span', { class: 'goal-forecast' }, forecast)),
    progressBar(goal.percent / 100, 'Points goal', `${goal.percent}% of ${points(target)}`))
}

// ---- the comb ------------------------------------------------------------------

const CELL_W = 56
const CELL_H = 64.66
const CELL_PATH = roundedPath(hexPoints(CELL_W, CELL_H, 1.25), 7)
let clipCount = 0

// Draws the cells once and then moves only the honey, so a change in
// progress rises in place instead of redrawing the row.
export class CombView {
  readonly el: HTMLOListElement
  private cells = new Map<string, { li: HTMLElement; fill: SVGElement; value: HTMLElement; label: HTMLElement; sr: HTMLElement }>()
  private order = ''

  constructor(label = 'Today, step by step') {
    this.el = h('ol', { class: 'comb', 'aria-label': label })
  }

  update(cells: CombCell[], current: string | null): void {
    const order = cells.map((c) => c.step).join(',')
    const fresh = order !== this.order
    if (fresh) this.build(cells)
    this.order = order
    for (const cell of cells) {
      const v = this.cells.get(cell.step)!
      v.li.dataset.state = cell.state
      v.li.toggleAttribute('data-now', cell.step === current)
      v.li.title = cell.detail
      const scale = `scaleY(${cell.fraction})`
      if (fresh) {
        // Fill from empty on first paint: the one orchestrated moment.
        requestAnimationFrame(() => requestAnimationFrame(() => { v.fill.style.transform = scale }))
      } else if (v.fill.style.transform !== scale) {
        v.fill.style.transform = scale
      }
      v.value.replaceChildren(...(cell.state === 'done' ? [icon('check', 14)] : []), cell.value)
      setText(v.sr, cell.detail + (cell.step === current ? ', working on it now' : ''))
    }
  }

  private build(cells: CombCell[]): void {
    this.cells.clear()
    this.el.style.setProperty('--cells', String(cells.length))
    this.el.replaceChildren(...cells.map((cell, i) => {
      const id = `comb-clip-${++clipCount}`
      const fill = svg('rect', { x: 0, y: 0, width: CELL_W, height: CELL_H, class: 'cell-fill', style: 'transform:scaleY(0)' })
      const value = h('span', { class: 'cell-value figure' })
      const label = h('span', { class: 'cell-label', 'aria-hidden': 'true' }, cell.label)
      const sr = hidden(cell.detail)
      const li = h('li', { class: 'cell', style: `--i:${i}` },
        h('span', { class: 'cell-hex', 'aria-hidden': 'true' },
          svg('svg', { viewBox: `0 0 ${CELL_W} ${CELL_H}`, class: 'cell-svg' },
            svg('defs', {}, svg('clipPath', { id }, svg('path', { d: CELL_PATH }))),
            svg('path', { d: CELL_PATH, class: 'cell-bg' }),
            // The clip sits on an untransformed group: on the rect itself it
            // would scale with the fill and let it spill past the edges.
            svg('g', { 'clip-path': `url(#${id})` }, fill),
            svg('path', { d: CELL_PATH, class: 'cell-edge' })),
          value),
        label, sr)
      this.cells.set(cell.step, { li, fill, value, label, sr })
      return li
    }))
  }
}

// ---- streaks -------------------------------------------------------------------

export function streaksView(state: UiState): HTMLElement | null {
  const { stats } = state
  const found = streaks(stats)
  const current = statsAreCurrent(stats) ? stats : null
  const extra: [string, string][] = []
  if (current?.dailyStreak) extra.push(['Daily streak', current.dailyStreak])
  if (current?.stampBonus) extra.push(['Stamp bonus', current.stampBonus])
  if (!found.length && !extra.length) return null
  return h('ul', { class: 'streaks' },
    ...found.map(({ label, info }) => {
      const pips = streakPips(info)
      const todayNote = info.todayDone === false ? ', today still open' : info.todayDone ? ', today done' : ''
      return h('li', { class: 'streak' },
        h('span', { class: 'streak-label' }, label),
        h('span', { class: 'pips', 'aria-hidden': 'true' }, ...pips.map((p) => h('span', { class: 'pip', 'data-state': p }))),
        h('span', { class: 'streak-value figure', 'aria-hidden': 'true' }, `${info.day}/${info.of}`),
        hidden(`day ${info.day} of ${info.of}${todayNote}`))
    }),
    ...extra.map(([label, value]) => h('li', { class: 'streak' },
      h('span', { class: 'streak-label' }, label),
      h('span', { class: 'streak-value figure wide' }, value))))
}

// ---- plan ----------------------------------------------------------------------

const PLAN_MARK: Record<PlanItem['action'], [IconName, string]> = {
  run: ['play', 'Will run'],
  skip: ['check', 'Done, skipped'],
  off: ['minus', 'Turned off'],
}

export function planList(plan: PlanItem[]): HTMLElement {
  return h('ul', { class: 'plan' }, ...plan.map((p) => {
    const [mark, said] = PLAN_MARK[p.action]
    const note = p.action === 'off' ? 'off' : p.action === 'run' && p.note === 'will run' ? '' : p.note
    return h('li', { class: `plan-row ${p.action}` },
      h('span', { class: 'mark' }, icon(mark, 14)),
      h('span', { class: 'plan-label' }, hidden(`${said}: `), p.label),
      note ? h('span', { class: 'plan-note' }, note) : null)
  }))
}

export function planSummary(plan: PlanItem[]): string {
  const run = plan.filter((p) => p.action === 'run').length
  return run === 0 ? 'Nothing left to do' : run === 1 ? '1 step to run' : `${run} steps to run`
}

// ---- runs ----------------------------------------------------------------------

const STATUS_MARK: Record<StepStatus | 'now' | 'queued', [IconName, string]> = {
  done: ['check', 'Done'],
  skipped: ['minus', 'Skipped'],
  failed: ['cross', 'Failed'],
  stopped: ['stop', 'Stopped'],
  now: ['ring', 'Running now'],
  queued: ['ring', 'Waiting'],
}

function stepRow(step: keyof typeof STEP_LABEL, status: StepStatus | 'now' | 'queued', note: string): HTMLElement {
  const [mark, said] = STATUS_MARK[status]
  return h('li', { class: `run-step ${status}` },
    h('span', { class: 'mark' }, status === 'now' ? spinner() : icon(mark, 14)),
    h('span', { class: 'run-step-label' }, hidden(`${said}: `), STEP_LABEL[step]),
    note ? h('span', { class: 'run-step-note', title: note }, note) : null)
}

// A comb cell whose outline is being traced: the "working" mark.
const SPIN_PATH = roundedPath(hexPoints(13.86, 16, 1.4), 2)
function spinner(): SVGElement {
  return svg('svg', { viewBox: '-1.07 0 16 16', class: 'spinner', 'aria-hidden': 'true' },
    svg('path', { d: SPIN_PATH, class: 'spinner-track' }),
    svg('path', { d: SPIN_PATH, class: 'spinner-trace', pathLength: 60 }))
}

function triggerText(job: Job): string {
  const steps = job.results.length + job.queue.length + (job.current ? 1 : 0)
  switch (job.trigger) {
    case 'prowl': return 'Background search round'
    case 'schedule': return 'Scheduled run'
    case 'startup': return 'Browser-start run'
    case 'nudge': return 'Run from the evening reminder'
    case 'recovery': return 'Resumed run'
    default: return job.force ? (steps === 1 ? 'Running one step' : 'Running selected steps') : 'Running the routine'
  }
}

// The live panel: built once, then updated in place on every job change, so
// the status line stays one live region and the clock ticks without redraws.
export class LivePanel {
  readonly el: HTMLElement
  private kicker = h('span', { class: 'live-kicker' })
  private title = h('h2', { class: 'live-title', id: 'live-title' })
  private clock = h('span', { class: 'live-clock figure', title: 'Time since the run started' })
  private status = h('p', { class: 'live-status', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' })
  private bar = progressBar(0, 'Searches')
  private barText = h('span', { class: 'live-search-text' })
  private search = h('div', { class: 'live-search' }, this.bar, this.barText)
  private steps = h('ol', { class: 'run-steps', 'aria-label': 'Steps in this run' })
  private ticker: ReturnType<typeof setInterval> | null = null
  private startedAt = 0
  private stepsKey = ''

  constructor() {
    this.el = h('section', { class: 'live', 'aria-labelledby': 'live-title', hidden: true },
      h('div', { class: 'live-head' },
        h('span', { class: 'live-dot', 'aria-hidden': 'true' }),
        this.kicker,
        this.clock),
      this.title,
      this.status,
      this.search,
      this.steps)
  }

  update(job: Job | null): void {
    if (!job) {
      this.el.hidden = true
      if (this.ticker) clearInterval(this.ticker)
      this.ticker = null
      return
    }
    this.el.hidden = false
    setText(this.kicker, triggerText(job))
    setText(this.title, job.current ? STEP_LABEL[job.current] : job.queue.length ? 'Between steps' : 'Wrapping up')
    setText(this.status, job.status || 'Working')
    this.startedAt = job.startedAt
    this.tick()
    if (!this.ticker) this.ticker = setInterval(() => this.tick(), 1000)

    const s = job.current === 'search' ? job.search : null
    this.search.hidden = !s
    if (s) {
      const total = s.submitted + s.remaining
      const text = `${s.submitted} of ${total} searches${s.round > 1 ? `, round ${s.round}` : ''}`
      setProgress(this.bar, total ? s.submitted / total : 0, text)
      setText(this.barText, text)
    }

    const rows: [keyof typeof STEP_LABEL, StepStatus | 'now' | 'queued', string][] = [
      ...job.results.map((r): [keyof typeof STEP_LABEL, StepStatus, string] => [r.step, r.status, r.note]),
      ...(job.current ? [[job.current, 'now', ''] as [keyof typeof STEP_LABEL, 'now', string]] : []),
      ...job.queue.map((q): [keyof typeof STEP_LABEL, 'queued', string] => [q, 'queued', '']),
    ]
    const key = JSON.stringify(rows)
    if (key !== this.stepsKey) {
      this.stepsKey = key
      this.steps.replaceChildren(...rows.map(([step, status, note]) => stepRow(step, status, note)))
    }
  }

  private tick(): void {
    setText(this.clock, stopwatch(Date.now() - this.startedAt))
  }
}

// The last finished run, when it ended today.
export function lastRunView(job: Job | null): HTMLElement | null {
  if (!job || localDayKey(new Date(job.heartbeatAt)) !== localDayKey()) return null
  const stopped = job.status === 'Stopped'
  const count = (s: StepStatus) => job.results.filter((r) => r.status === s).length
  const failed = count('failed')
  const parts = [
    count('done') && `${count('done')} done`,
    count('skipped') && `${count('skipped')} skipped`,
    failed && `${failed} failed`,
  ].filter(Boolean).join(', ')
  return h('section', { class: `last-run${failed ? ' has-failed' : ''}${stopped ? ' stopped' : ''}`, 'aria-labelledby': 'last-run-title' },
    h('div', { class: 'last-run-head' },
      h('h2', { id: 'last-run-title' }, stopped ? 'Stopped' : failed ? 'Finished with problems' : 'Finished'),
      h('span', { class: 'last-run-when' }, `${clockTime(job.heartbeatAt)}, took ${duration(job.heartbeatAt - job.startedAt)}`)),
    parts ? h('p', { class: 'last-run-counts' }, parts) : null,
    h('ol', { class: 'run-steps compact' },
      ...job.results.map((r) => stepRow(r.step, r.status, r.status === 'done' || r.status === 'failed' ? r.note : ''))))
}

// ---- problems and first run ------------------------------------------------------

// The last read failed and nothing newer arrived: most often not signed in.
export function readProblem(state: UiState): string | null {
  const last = state.lastJob
  if (state.job || !last) return null
  const failed = [...last.results].reverse().find((r) => r.step === 'stats' && r.status === 'failed')
  if (!failed) return null
  if (state.stats && state.stats.at >= last.startedAt) return null
  return failed.note
}

export function isFirstRun(state: UiState): boolean {
  return !state.stats && !state.lastJob && !state.job
}

// ---- log -----------------------------------------------------------------------

const LEVEL_MARK: Record<LogEntry['level'], [IconName, string]> = {
  info: ['dot', 'Note'],
  ok: ['check', 'Done'],
  warn: ['alert', 'Warning'],
  error: ['cross', 'Problem'],
}

export function logRow(entry: LogEntry): HTMLElement {
  const [mark, said] = LEVEL_MARK[entry.level] ?? LEVEL_MARK.info
  return h('li', { class: `log-row ${entry.level}` },
    h('time', { class: 'figure', datetime: new Date(entry.at).toISOString() }, clockTime(entry.at)),
    h('span', { class: 'mark' }, icon(mark, 14)),
    h('span', { class: 'log-text' }, hidden(`${said}: `), entry.text))
}
