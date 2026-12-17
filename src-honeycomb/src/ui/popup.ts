// The popup: balance, today's comb, the run controls, the live run, the plan,
// streaks, one-step runs and the latest log lines. Built once from one
// storage read; afterwards only the parts whose storage keys changed redraw.

import { STEP_IDS, STEP_LABEL } from '../shared/settings.ts'
import type { StepId } from '../shared/settings.ts'
import { send, type Command } from '../shared/messages.ts'
import { buildPlan } from '../core/plan.ts'
import { combCells, combSummary } from './comb.ts'
import { h, icon, mount } from './dom.ts'
import { loadState, updateParts, watchState, type Part, type UiState } from './store.ts'
import { applyTheme, bootTheme } from './theme.ts'
import {
  CombView, LivePanel, balanceView, isFirstRun, lastRunView, logRow, planList, planSummary, readProblem, streaksView,
} from './today.ts'

bootTheme()

const heroRoot = document.getElementById('hero')!
const app = document.getElementById('app')!
document.getElementById('open-dashboard')?.addEventListener('click', () => {
  void chrome.runtime.openOptionsPage()
  window.close()
})

let state: UiState
let pending: 'run' | 'stop' | 'refresh' | 'step' | null = null
let errorText = ''

async function command(cmd: Command, what: typeof pending): Promise<void> {
  pending = what
  errorText = ''
  renderControls()
  const reply = await send(cmd).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
  if (!reply.ok) errorText = reply.error || 'The extension did not answer. Reopen the popup and try again.'
  if (what !== 'stop' || !reply.ok) pending = null
  renderControls()
}

// ---- the hero: balance (or welcome, or a read problem), comb, controls ------

const top = h('div', { class: 'top' })
const comb = new CombView()
const combNote = h('p', { class: 'comb-note' })
const combWrap = h('div', { class: 'comb-wrap' }, comb.el, combNote)
const runButton = h('button', { type: 'button', class: 'btn btn-big run' })
const refreshButton = h('button', { type: 'button', class: 'btn btn-big refresh', title: 'Read your Rewards page again' },
  icon('refresh'), 'Refresh')
const errorLine = h('p', { class: 'alert', role: 'alert', hidden: true })
mount(heroRoot, top, combWrap, h('div', { class: 'controls' }, runButton, refreshButton), errorLine)

runButton.addEventListener('click', () => {
  if (state.job) void command({ type: 'stop' }, 'stop')
  else void command({ type: 'runRoutine' }, 'run')
})
refreshButton.addEventListener('click', () => void command({ type: 'refreshStats' }, 'refresh'))

function renderTop(): void {
  if (isFirstRun(state)) {
    mount(top,
      h('div', { class: 'welcome' },
        h('h1', null, 'Ready for today’s routine'),
        h('p', null, 'Sign in to bing.com in this browser profile, then press Run routine. Honeycomb reads your Rewards page first and does only what today still needs.'),
        h('a', { class: 'welcome-link', href: 'https://www.bing.com/', target: '_blank', rel: 'noreferrer' }, 'Open bing.com to sign in', icon('external', 14))))
    combWrap.hidden = true
    return
  }
  const problem = readProblem(state)
  mount(top,
    state.stats || !problem ? balanceView(state) : null,
    problem
      ? h('div', { class: 'alert problem' },
        icon('alert'),
        h('div', null,
          h('p', { class: 'alert-title' }, 'Rewards could not be read'),
          h('p', null, 'Check that this browser profile is signed in to bing.com, then refresh.'),
          h('p', { class: 'alert-detail' }, `Last attempt: ${problem}`),
          h('a', { href: 'https://rewards.bing.com/', target: '_blank', rel: 'noreferrer' }, 'Open Rewards', icon('external', 14))))
      : null)
  combWrap.hidden = !!problem
}

function renderComb(): void {
  const cells = combCells(state.settings, state.stats)
  comb.update(cells, state.job?.current ?? null)
  const summary = combSummary(cells)
  combNote.textContent = !summary.known
    ? 'Today’s progress shows after the next read.'
    : summary.done === summary.total ? 'Everything is done for today.' : ''
  combNote.hidden = !combNote.textContent
}

function renderControls(): void {
  const job = state.job
  if (!job && pending === 'stop') pending = null
  runButton.replaceChildren()
  if (job) {
    runButton.className = 'btn btn-big btn-danger run'
    runButton.append(icon('stop'), pending === 'stop' ? 'Stopping…' : 'Stop')
    runButton.disabled = pending === 'stop'
  } else {
    runButton.className = 'btn btn-big btn-primary run'
    runButton.append(icon('play'), pending === 'run' ? 'Starting…' : 'Run routine')
    runButton.disabled = pending === 'run'
  }
  refreshButton.disabled = !!job || pending != null
  errorLine.hidden = !errorText
  errorLine.replaceChildren(icon('alert'), h('span', null, errorText))
}

// ---- the rest -----------------------------------------------------------------

const live = new LivePanel()
const lastRunSlot = h('div', { class: 'slot' })
const planSection = h('section', { class: 'section plan-section', 'aria-labelledby': 'plan-title' })
const streaksSection = h('section', { class: 'section', 'aria-labelledby': 'streaks-title' })
const stepButtons = STEP_IDS.map((id: StepId) =>
  h('button', { type: 'button', class: 'chip', onclick: () => void command({ type: 'runSteps', steps: [id] }, 'step') }, STEP_LABEL[id]))
const oneStep = h('details', { class: 'section one-step' },
  h('summary', null, h('h2', null, 'Run one step'), h('span', { class: 'aside' }, 'Runs even if today looks done')),
  h('div', { class: 'chips' }, ...stepButtons))
const activity = h('section', { class: 'section', 'aria-labelledby': 'activity-title' })
mount(app, live.el, lastRunSlot, planSection, streaksSection, oneStep, activity)

function renderPlan(): void {
  planSection.hidden = !!state.job
  if (state.job) return
  const plan = buildPlan(state.settings, state.stats)
  mount(planSection,
    h('div', { class: 'section-head' },
      h('h2', { id: 'plan-title' }, 'If you run it now'),
      h('span', { class: 'aside' }, planSummary(plan))),
    planList(plan))
}

function renderStreaks(): void {
  const view = streaksView(state)
  streaksSection.hidden = !view
  if (view) mount(streaksSection, h('div', { class: 'section-head' }, h('h2', { id: 'streaks-title' }, 'Streaks')), view)
}

function renderActivity(): void {
  const recent = state.log.slice(-4).reverse()
  mount(activity,
    h('div', { class: 'section-head' },
      h('h2', { id: 'activity-title' }, 'Recent activity'),
      h('a', { class: 'aside-link', href: 'dashboard.html#activity', target: '_blank' }, 'Full log')),
    recent.length
      ? h('ol', { class: 'log' }, ...recent.map(logRow))
      : h('p', { class: 'empty' }, 'Nothing yet. Runs and reads are listed here.'))
}

const parts: Part[] = [
  { keys: ['settings'], render: (s) => applyTheme(s.settings.appearance, s.settings.accent) },
  { keys: ['settings', 'stats', 'history', 'lastJob', 'job'], render: renderTop },
  { keys: ['settings', 'stats', 'job'], render: renderComb },
  { keys: ['job'], render: renderControls },
  { keys: ['job'], render: (s) => live.update(s.job) },
  { keys: ['job', 'lastJob', 'stats'], render: (s) => mount(lastRunSlot, s.job || readProblem(s) ? null : lastRunView(s.lastJob)) },
  { keys: ['settings', 'stats', 'job'], render: renderPlan },
  { keys: ['stats'], render: renderStreaks },
  { keys: ['job'], render: (s) => stepButtons.forEach((b) => { b.disabled = !!s.job }) },
  { keys: ['log'], render: renderActivity },
]

loadState().then((loaded) => {
  state = loaded
  updateParts(parts, state, null)
  document.body.classList.add('ready')
  watchState(state, (changed) => updateParts(parts, state, changed))
}).catch((e: unknown) => {
  mount(heroRoot, h('p', { class: 'alert', role: 'alert' }, icon('alert'), `Could not open: ${e instanceof Error ? e.message : e}`))
})

// Keep the "read 5 min ago" style times honest while the popup stays open.
setInterval(() => { if (state) renderTop() }, 30_000)

