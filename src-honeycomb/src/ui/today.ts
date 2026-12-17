// The "Today" block both pages show: balance, goal, today's progress and the
// run plan. Pure render from storage values.

import type { Settings } from '../shared/settings.ts'
import { STEP_LABEL } from '../shared/settings.ts'
import type { HistoryPoint, Job, Stats } from '../shared/storage.ts'
import { buildPlan } from '../core/plan.ts'
import { goalForecast, recentPace } from '../core/history.ts'
import { parsePoints, progressPair, statsAreCurrent } from '../core/verdicts.ts'
import { h, progressBar, relativeTime } from './dom.ts'

export function balanceCard(stats: Stats | null, history: HistoryPoint[], settings: Settings): HTMLElement {
  const balance = parsePoints(stats?.availablePoints)
  const pace = recentPace(history)
  const goal = goalForecast(balance, settings.goalPoints, pace)
  return h('section', { class: 'card balance' },
    h('div', { class: 'balance-row' },
      h('div', null,
        h('div', { class: 'eyebrow' }, 'Available points'),
        h('div', { class: 'big' }, balance != null ? balance.toLocaleString() : '—')),
      stats?.membership ? h('span', { class: 'pill' }, stats.membership) : null),
    h('div', { class: 'muted small' },
      stats ? `Read ${relativeTime(stats.at)}` : 'Not read yet',
      pace ? ` · about ${pace.toLocaleString()} a day lately` : ''),
    goal
      ? h('div', { class: 'goal' },
        progressBar(goal.percent / 100, 'Goal progress'),
        h('div', { class: 'small muted' },
          goal.remaining === 0
            ? `Goal of ${settings.goalPoints.toLocaleString()} reached`
            : `${goal.remaining.toLocaleString()} to go${goal.days != null ? ` · about ${goal.days} day${goal.days === 1 ? '' : 's'}` : ''}`))
      : null)
}

function progressRow(label: string, value: string | null | undefined, hint?: string): HTMLElement {
  const pair = progressPair(value)
  const done = !!pair && pair[0] >= pair[1]
  return h('div', { class: `prog ${done ? 'done' : ''}` },
    h('div', { class: 'prog-head' },
      h('span', null, label),
      h('span', { class: 'prog-val' }, pair ? `${pair[0]}/${pair[1]}` : value ?? '—')),
    pair ? progressBar(pair[0] / pair[1], label) : null,
    hint ? h('div', { class: 'small muted' }, hint) : null)
}

function streakDay(value: string | null | undefined): string | undefined {
  const m = String(value ?? '').match(/day \d+ of \d+/i)
  return m ? m[0] : undefined
}

export function progressCard(stats: Stats | null): HTMLElement {
  const current = statsAreCurrent(stats) ? stats : null
  const acts = current?.activities
  const ke = current?.keepEarning
  return h('section', { class: 'card' },
    h('h2', null, 'Today'),
    !current ? h('p', { class: 'muted small' }, "Today's progress hasn't been read yet.") : null,
    progressRow('Web searches', current?.searchPoints),
    progressRow('Daily set', acts?.dailySet, streakDay(acts?.dailySet)),
    progressRow('Image search', acts?.visualSearch, streakDay(acts?.visualSearch)),
    progressRow('Keep earning', ke && ke.total ? `${ke.total - ke.open}/${ke.total}` : null),
    progressRow('Bing app (phone)', acts?.bingApp, streakDay(acts?.bingApp)),
    current && (current.readyToClaim || current.dailyStreak || current.stampBonus)
      ? h('div', { class: 'chips' },
        current.readyToClaim ? h('span', { class: 'chip' }, `Ready to claim: ${current.readyToClaim}`) : null,
        current.dailyStreak ? h('span', { class: 'chip' }, `Streak: ${current.dailyStreak}`) : null,
        current.stampBonus ? h('span', { class: 'chip' }, `Stamps: ${current.stampBonus}`) : null)
      : null)
}

export function planCard(settings: Settings, stats: Stats | null, job: Job | null): HTMLElement {
  if (job) {
    return h('section', { class: 'card running' },
      h('h2', null, 'Running now'),
      h('p', { class: 'status' }, h('span', { class: 'spinner', 'aria-hidden': 'true' }), job.status),
      h('ul', { class: 'plan' },
        ...job.results.map((r) => h('li', { class: r.status }, h('b', null, r.status === 'done' ? '✓' : r.status === 'skipped' ? '–' : '✕'), ` ${labelOf(r.step)}: ${r.note}`)),
        ...(job.current ? [h('li', { class: 'now' }, h('b', null, '›'), ` ${labelOf(job.current)}`)] : []),
        ...job.queue.map((s) => h('li', { class: 'queued' }, h('b', null, '·'), ` ${labelOf(s)}`))))
  }
  return h('section', { class: 'card' },
    h('h2', null, 'If you run it now'),
    h('ul', { class: 'plan' },
      ...buildPlan(settings, stats).map((p) =>
        h('li', { class: p.action }, h('b', null, p.action === 'run' ? '›' : p.action === 'skip' ? '–' : '·'), ` ${p.label}: ${p.note}`))))
}

function labelOf(step: keyof typeof STEP_LABEL): string {
  return STEP_LABEL[step]
}
