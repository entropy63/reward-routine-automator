// The dashboard (the extension's options page): overview, settings and the
// full activity log. Built once from one storage read; afterwards each part
// redraws only when its own storage keys change. It is an extension page
// only; nothing here is exposed to websites.

import { DEFAULT_SETTINGS, STEP_IDS, STEP_LABEL, getSettings } from '../shared/settings.ts'
import type { StepId } from '../shared/settings.ts'
import type { LogEntry } from '../shared/storage.ts'
import { KEYS } from '../shared/storage.ts'
import { send, type Command } from '../shared/messages.ts'
import { buildPlan } from '../core/plan.ts'
import { backupFileName, makeBackup, readBackup } from '../core/backup.ts'
import { combCells, combSummary } from './comb.ts'
import { HistoryChart } from './chart.ts'
import { confirmButton, flash, h, icon, mount, setText } from './dom.ts'
import { clockTime, dayHeading, hhmm } from './format.ts'
import { buildSettingsForm, syncSettingsForm } from './settings-form.ts'
import { loadState, updateParts, watchState, type Part, type UiState } from './store.ts'
import { applyTheme, bootTheme } from './theme.ts'
import {
  CombView, LivePanel, balanceView, isFirstRun, lastRunView, logRow, planList, planSummary, readProblem, streaksView,
} from './today.ts'

bootTheme()

let state: UiState
let pending: 'run' | 'stop' | 'refresh' | 'step' | null = null
let errorText = ''

async function command(cmd: Command, what: typeof pending): Promise<void> {
  pending = what
  errorText = ''
  renderControls()
  const reply = await send(cmd).catch((e: unknown) => ({ ok: false, error: e instanceof Error ? e.message : String(e) }))
  if (!reply.ok) errorText = reply.error || 'The extension did not answer. Reload this page and try again.'
  if (what !== 'stop' || !reply.ok) pending = null
  renderControls()
}

// ---- header ------------------------------------------------------------------

const headStatus = h('span', { class: 'head-status', 'aria-hidden': 'true' })
const headButton = h('button', { type: 'button', class: 'btn btn-sm' })
headButton.addEventListener('click', () => {
  if (state.job) void command({ type: 'stop' }, 'stop')
  else void command({ type: 'runRoutine' }, 'run')
})
mount(document.getElementById('head-run')!, headStatus, headButton)

// ---- overview ----------------------------------------------------------------

const band = h('div', { class: 'band' })
const balanceSlot = h('div', { class: 'band-balance' })
const comb = new CombView()
const combAside = h('span', { class: 'aside' })
const combNote = h('p', { class: 'comb-note' })
const streakSlot = h('div', { class: 'band-streaks' })
const todaySlot = h('div', { class: 'band-today' },
  h('div', { class: 'band-today-head' }, h('h2', null, 'Today'), combAside),
  comb.el, combNote, streakSlot)

const chart = new HistoryChart()
const runButton = h('button', { type: 'button', class: 'btn btn-big run' })
const refreshButton = h('button', { type: 'button', class: 'btn btn-big', onclick: () => void command({ type: 'refreshStats' }, 'refresh') },
  icon('refresh'), 'Refresh stats')
runButton.addEventListener('click', () => {
  if (state.job) void command({ type: 'stop' }, 'stop')
  else void command({ type: 'runRoutine' }, 'run')
})
const errorLine = h('p', { class: 'alert', role: 'alert', hidden: true })
const live = new LivePanel()
const lastRunSlot = h('div', { class: 'last-run-slot' })
const planSlot = h('div', { class: 'plan-slot' })
const stepButtons = STEP_IDS.map((id: StepId) =>
  h('button', { type: 'button', class: 'chip', onclick: () => void command({ type: 'runSteps', steps: [id] }, 'step') }, STEP_LABEL[id]))
const automationSlot = h('div', { class: 'automation-slot' })

const overview = h('div', { class: 'overview-grid' },
  h('section', { class: 'panel chart-panel', 'aria-labelledby': 'chart-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'chart-title' }, 'Points per day')),
    chart.el),
  h('section', { class: 'panel routine-panel', 'aria-labelledby': 'routine-title' },
    h('div', { class: 'panel-head' }, h('h2', { id: 'routine-title' }, 'Routine')),
    h('div', { class: 'controls' }, runButton, refreshButton),
    errorLine,
    live.el,
    lastRunSlot,
    planSlot,
    h('details', { class: 'one-step' },
      h('summary', null, h('h3', null, 'Run one step'), h('span', { class: 'aside' }, 'Runs even if today looks done')),
      h('div', { class: 'chips' }, ...stepButtons))),
  h('section', { class: 'panel automation-panel', 'aria-labelledby': 'automation-title' },
    h('div', { class: 'panel-head' },
      h('h2', { id: 'automation-title' }, 'Automation'),
      h('a', { class: 'aside-link', href: '#settings-start' }, 'Change')),
    automationSlot))
mount(document.getElementById('overview-root')!, band, overview)

function renderBand(): void {
  if (isFirstRun(state)) {
    band.classList.add('first')
    mount(band,
      h('div', { class: 'welcome' },
        h('h2', null, 'Welcome to Honeycomb'),
        h('p', null, 'Honeycomb runs your daily Microsoft Rewards routine in this browser profile and does only what today still needs.'),
        h('ol', { class: 'welcome-steps' },
          // One child per item: the list is a grid of number and text.
          h('li', null, h('span', null, 'Sign in to ', h('a', { href: 'https://www.bing.com/', target: '_blank', rel: 'noreferrer' }, 'bing.com'), ' in this browser profile.')),
          h('li', null, h('span', null, 'Press Run routine. The first run reads your Rewards page, then works through the steps.')),
          h('li', null, h('span', null, 'Choose when it runs by itself: at browser start, at a set time, or in background rounds. ', h('a', { href: '#settings-start' }, 'Open the settings'))))),
      todaySlot)
    todaySlot.hidden = true
    return
  }
  band.classList.remove('first')
  todaySlot.hidden = false
  const problem = readProblem(state)
  mount(balanceSlot,
    balanceView(state),
    problem
      ? h('div', { class: 'alert problem' }, icon('alert'),
        h('div', null,
          h('p', { class: 'alert-title' }, 'Rewards could not be read'),
          h('p', null, 'Check that this browser profile is signed in to bing.com, then refresh stats.'),
          h('p', { class: 'alert-detail' }, `Last attempt: ${problem}`),
          h('a', { href: 'https://rewards.bing.com/', target: '_blank', rel: 'noreferrer' }, 'Open Rewards', icon('external', 14))))
      : null)
  if (band.firstElementChild !== balanceSlot) mount(band, balanceSlot, todaySlot)
}

function renderComb(): void {
  const cells = combCells(state.settings, state.stats)
  comb.update(cells, state.job?.current ?? null)
  const summary = combSummary(cells)
  setText(combAside, summary.known ? `${summary.done} of ${summary.total} done` : '')
  combNote.textContent = !summary.known ? 'Today’s progress shows after the next read.' : ''
  combNote.hidden = !combNote.textContent
  const streaks = streaksView(state)
  if (streaks) mount(streakSlot, streaks)
  else mount(streakSlot)
}

function renderControls(): void {
  const job = state.job
  if (!job && pending === 'stop') pending = null
  for (const [btn, big] of [[runButton, true], [headButton, false]] as const) {
    btn.replaceChildren()
    const size = big ? 'btn-big' : 'btn-sm'
    if (job) {
      btn.className = `btn ${size} btn-danger run`
      btn.append(icon('stop', big ? 16 : 14), pending === 'stop' ? 'Stopping…' : 'Stop')
      btn.disabled = pending === 'stop'
    } else {
      btn.className = `btn ${size} btn-primary run`
      btn.append(icon('play', big ? 16 : 14), pending === 'run' ? 'Starting…' : 'Run routine')
      btn.disabled = pending === 'run'
    }
  }
  refreshButton.disabled = !!job || pending != null
  for (const b of stepButtons) b.disabled = !!job || pending != null
  errorLine.hidden = !errorText
  errorLine.replaceChildren(icon('alert'), h('span', null, errorText))
  const s = job?.current === 'search' ? job.search : null
  setText(headStatus, job ? `${job.current ? STEP_LABEL[job.current] : 'Working'}${s ? ` ${s.submitted}/${s.submitted + s.remaining}` : ''}` : '')
  headStatus.hidden = !job
}

function renderPlan(): void {
  if (state.job) { mount(planSlot); return }
  const plan = buildPlan(state.settings, state.stats)
  mount(planSlot,
    h('div', { class: 'sub-head' }, h('h3', null, 'If you run it now'), h('span', { class: 'aside' }, planSummary(plan))),
    planList(plan))
}

function automationRow(name: string, on: boolean, text: string, ...extras: (string | null)[]): HTMLElement {
  return h('div', { class: `auto-row${on ? ' on' : ''}` },
    h('dt', null, h('span', { class: 'auto-dot', 'aria-hidden': 'true' }), name),
    h('dd', null, text, ...extras.map((x) => (x ? h('span', { class: 'auto-extra' }, x) : null))))
}

function renderAutomation(): void {
  const s = state.settings
  const sch = state.schedule ?? {}
  const startup = s.runOnStartup
    ? [s.confirmStartup ? `Runs after a ${s.confirmDelaySec} s countdown you can cancel` : 'Runs straight away', s.oncePerDay ? 'once a day' : 'every start'].join(', ')
    : 'Off'
  const pendingStart = sch.pendingStartupAt && sch.pendingStartupAt > Date.now() ? `Starting at ${clockTime(sch.pendingStartupAt)}` : null
  const prowl = s.prowlEnabled ? `Every ${s.prowlMinMin} to ${s.prowlMaxMin} min until the search cap` : 'Off'
  const quiet = s.prowlEnabled && s.quietHoursEnabled ? `Quiet from ${hhmm(s.quietStart)} to ${hhmm(s.quietEnd)}` : null
  const nextRound = s.prowlEnabled && sch.nextProwlAt ? `Next round around ${clockTime(sch.nextProwlAt)}` : null
  mount(automationSlot, h('dl', { class: 'automation' },
    automationRow('Browser start', s.runOnStartup, startup, pendingStart),
    automationRow('Daily run', s.scheduleEnabled, s.scheduleEnabled ? `At ${hhmm(s.scheduleTime)}` : 'Off'),
    automationRow('Evening reminder', s.nudgeEnabled, s.nudgeEnabled ? `At ${hhmm(s.nudgeTime)}, when something is still open` : 'Off'),
    automationRow('Background rounds', s.prowlEnabled, prowl, quiet, nextRound)))
}

// ---- settings and data ------------------------------------------------------------

// A file input outside everything that redraws, so a pick survives a redraw.
const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true })
importInput.addEventListener('change', async () => {
  const file = importInput.files?.[0]
  importInput.value = ''
  if (!file) return
  try {
    const { settings, history } = readBackup(await file.text())
    await chrome.storage.sync.set({ settings })
    if (history.length) await chrome.storage.local.set({ [KEYS.history]: history })
    flash(`Backup restored${history.length ? ` with ${history.length} days of history` : ''}`)
  } catch (err) {
    flash(err instanceof Error ? err.message : 'That file could not be read')
  }
})
document.body.append(importInput)

async function exportBackup(): Promise<void> {
  const backup = makeBackup(await getSettings(), state.history, chrome.runtime.getManifest().version)
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const a = h('a', { href: url, download: backupFileName() })
  document.body.append(a)
  a.click()
  a.remove()
  setTimeout(() => URL.revokeObjectURL(url), 5000)
  flash('Backup saved to your downloads')
}

async function copyDiagnostics(): Promise<void> {
  const data = await chrome.storage.local.get([KEYS.stats, KEYS.lastJob, KEYS.schedule])
  const report = {
    version: chrome.runtime.getManifest().version,
    userAgent: navigator.userAgent,
    settings: state.settings,
    ...data,
    log: state.log.slice(-60),
  }
  await navigator.clipboard.writeText(JSON.stringify(report, null, 2))
  flash('Diagnostics copied')
}

function dataAction(button: HTMLElement, text: string): HTMLElement {
  return h('div', { class: 'data-action' }, button, h('p', { class: 'row-hint' }, text))
}

const dataRows = h('div', { class: 'data-actions' },
  dataAction(h('button', { type: 'button', class: 'btn', onclick: () => void exportBackup() }, icon('download'), 'Export backup'),
    'Saves your settings and points history as a file.'),
  dataAction(h('button', { type: 'button', class: 'btn', onclick: () => importInput.click() }, icon('upload'), 'Import backup'),
    'Restores settings and history from a Honeycomb file.'),
  dataAction(h('button', { type: 'button', class: 'btn', onclick: () => void copyDiagnostics() }, icon('copy'), 'Copy diagnostics'),
    'Settings, the last run and recent log lines, for a bug report.'),
  dataAction(confirmButton('Clear points history', 'Press again to clear', async () => {
    const reply = await send({ type: 'resetHistory' })
    flash(reply.ok ? 'Points history cleared' : reply.error || 'Could not clear the history')
  }), 'Empties the chart. Your Rewards balance is not touched.'),
  dataAction(confirmButton('Restore default settings', 'Press again to restore', async () => {
    await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS })
    flash('Default settings restored')
  }), 'Puts every setting back to how it started.'))

mount(document.getElementById('settings-root')!, buildSettingsForm(dataRows))

// ---- activity log -------------------------------------------------------------

let logFilter: 'all' | 'problems' = 'all'
let logLimit = 150
const logList = h('div', { class: 'log-days' })
const logMore = h('button', { type: 'button', class: 'btn btn-sm log-more', onclick: () => { logLimit += 200; renderLog() } }, 'Show older entries')
const filterButtons = ([['all', 'Everything'], ['problems', 'Problems only']] as const).map(([value, label]) =>
  h('button', {
    type: 'button', class: 'seg-btn', 'aria-pressed': String(value === logFilter),
    onclick: () => {
      logFilter = value
      for (const b of filterButtons) b.setAttribute('aria-pressed', String(b === filterButtons[value === 'all' ? 0 : 1]))
      renderLog()
    },
  }, label))

function shownEntries(): LogEntry[] {
  return (logFilter === 'problems' ? state.log.filter((e) => e.level === 'warn' || e.level === 'error') : state.log).slice().reverse()
}

mount(document.getElementById('activity-root')!,
  h('div', { class: 'activity-head' },
    h('h1', { id: 'activity-title' }, 'Activity'),
    h('div', { class: 'activity-tools' },
      h('div', { class: 'seg-buttons', role: 'group', 'aria-label': 'Show' }, ...filterButtons),
      h('button', {
        type: 'button', class: 'btn btn-sm', onclick: async () => {
          await navigator.clipboard.writeText(shownEntries().map((e) => `${new Date(e.at).toISOString()} [${e.level}] ${e.text}`).join('\n'))
          flash('Log copied')
        },
      }, icon('copy', 14), 'Copy'),
      confirmButton('Clear', 'Press again to clear', () => send({ type: 'clearLog' }), 'btn btn-sm'))),
  logList, logMore)

function renderLog(): void {
  const entries = shownEntries()
  const shown = entries.slice(0, logLimit)
  logMore.hidden = entries.length <= logLimit
  if (!shown.length) {
    mount(logList, h('p', { class: 'empty' }, logFilter === 'problems' ? 'No warnings or problems.' : 'Nothing logged yet. Runs, reads and schedule events show up here.'))
    return
  }
  const groups: HTMLElement[] = []
  let heading = ''
  let list: HTMLElement | null = null
  for (const e of shown) {
    const d = dayHeading(e.at)
    if (d !== heading || !list) {
      heading = d
      list = h('ol', { class: 'log' })
      groups.push(h('section', { class: 'log-day', 'aria-label': d }, h('h2', { class: 'log-day-title' }, d), list))
    }
    list.append(logRow(e))
  }
  logList.replaceChildren(...groups)
}

// ---- section highlighting in the header -----------------------------------------

const navLinks = [...document.querySelectorAll<HTMLAnchorElement>('.dash-nav a')]
const sections = navLinks.map((a) => document.querySelector(a.hash)).filter((el): el is HTMLElement => !!el)
const spy = new IntersectionObserver((entries) => {
  for (const entry of entries) {
    if (!entry.isIntersecting) continue
    for (const a of navLinks) a.toggleAttribute('aria-current', a.hash === `#${entry.target.id}`)
  }
}, { rootMargin: '-40% 0px -55% 0px' })
for (const s of sections) spy.observe(s)

// ---- wiring ----------------------------------------------------------------------

const parts: Part[] = [
  { keys: ['settings'], render: (s) => { applyTheme(s.settings.appearance, s.settings.accent); syncSettingsForm(s.settings) } },
  { keys: ['settings', 'stats', 'history', 'lastJob', 'job'], render: renderBand },
  { keys: ['settings', 'stats', 'job'], render: renderComb },
  { keys: ['history'], render: (s) => chart.update(s.history) },
  { keys: ['job'], render: renderControls },
  { keys: ['job'], render: (s) => live.update(s.job) },
  { keys: ['job', 'lastJob', 'stats'], render: (s) => mount(lastRunSlot, s.job || readProblem(s) ? null : lastRunView(s.lastJob)) },
  { keys: ['settings', 'stats', 'job'], render: renderPlan },
  { keys: ['settings', 'schedule'], render: renderAutomation },
  { keys: ['log'], render: renderLog },
]

loadState().then((loaded) => {
  state = loaded
  updateParts(parts, state, null)
  document.body.classList.add('ready')
  watchState(state, (changed) => updateParts(parts, state, changed))
  if (location.hash) document.querySelector(location.hash)?.scrollIntoView()
}).catch((e: unknown) => {
  mount(document.getElementById('overview-root')!, h('p', { class: 'alert', role: 'alert' }, icon('alert'), `Could not open: ${e instanceof Error ? e.message : e}`))
})

// Relative times ("read 5 min ago") and the automation line stay current.
setInterval(() => {
  if (!state || document.visibilityState !== 'visible') return
  renderBand()
  renderAutomation()
}, 30_000)

