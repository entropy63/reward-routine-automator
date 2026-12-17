// The popup: today's numbers, the run plan and the run controls.

import type { StepId } from '../shared/settings.ts'
import { STEP_IDS, STEP_LABEL, getSettings } from '../shared/settings.ts'
import type { HistoryPoint, Job, LogEntry, Stats } from '../shared/storage.ts'
import { KEYS, getLocal } from '../shared/storage.ts'
import { send, type Command } from '../shared/messages.ts'
import { applyTheme, clockTime, h, mount, watchStorage } from './dom.ts'
import { balanceCard, planCard, progressCard } from './today.ts'

const root = document.getElementById('app')!
let errorText = ''

async function command(cmd: Command): Promise<void> {
  const reply = await send(cmd).catch((e) => ({ ok: false, error: String(e) }))
  errorText = reply.ok ? '' : reply.error || 'Something went wrong.'
  void render()
}

async function render(): Promise<void> {
  const [settings, stats, history, job, entries] = await Promise.all([
    getSettings(),
    getLocal<Stats | null>(KEYS.stats, null),
    getLocal<HistoryPoint[]>(KEYS.history, []),
    getLocal<Job | null>(KEYS.job, null),
    getLocal<LogEntry[]>(KEYS.log, []),
  ])
  applyTheme(settings.appearance, settings.accent)

  const stepButtons = STEP_IDS.map((id: StepId) =>
    h('button', { class: 'chip-btn', disabled: !!job, onclick: () => command({ type: 'runSteps', steps: [id] }), title: `Run only: ${STEP_LABEL[id]}` }, STEP_LABEL[id]))

  mount(root,
    h('header', { class: 'top' },
      h('div', { class: 'brand' }, h('img', { src: 'icons/icon32.png', alt: '', width: 20, height: 20 }), 'Honeycomb'),
      h('div', { class: 'top-actions' },
        h('a', { class: 'icon-btn', href: 'https://rewards.bing.com/', target: '_blank', rel: 'noreferrer', title: 'Open Rewards' }, 'Rewards'),
        h('button', { class: 'icon-btn', onclick: () => chrome.runtime.openOptionsPage(), title: 'Dashboard and settings' }, 'Dashboard'))),
    h('div', { class: 'run-row' },
      job
        ? h('button', { class: 'primary danger', onclick: () => command({ type: 'stop' }) }, 'Stop')
        : h('button', { class: 'primary', onclick: () => command({ type: 'runRoutine' }) }, 'Run routine'),
      h('button', { class: 'secondary', disabled: !!job, onclick: () => command({ type: 'refreshStats' }) }, 'Refresh stats')),
    errorText ? h('p', { class: 'error', role: 'alert' }, errorText) : null,
    balanceCard(stats, history, settings),
    planCard(settings, stats, job),
    progressCard(stats),
    h('details', { class: 'card' },
      h('summary', null, 'Run one step'),
      h('p', { class: 'small muted' }, 'A single step always runs, even if today looks done.'),
      h('div', { class: 'chip-row' }, ...stepButtons)),
    h('section', { class: 'card' },
      h('h2', null, 'Recent activity'),
      entries.length
        ? h('ul', { class: 'log' }, ...entries.slice(-6).reverse().map((e) =>
          h('li', { class: e.level }, h('time', null, clockTime(e.at)), ' ', e.text)))
        : h('p', { class: 'muted small' }, 'Nothing yet.')))
}

watchStorage([KEYS.stats, KEYS.job, KEYS.log, KEYS.history, 'settings'], () => void render())
void render()
