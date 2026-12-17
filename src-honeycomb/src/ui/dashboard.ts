// The dashboard (the extension's options page): overview, points history,
// settings and the full activity log. It is an extension page only; nothing
// here is exposed to websites.

import type { QuerySourceId, Settings, StepId } from '../shared/settings.ts'
import {
  DEFAULT_SETTINGS, QUERY_SOURCE_IDS, QUERY_SOURCE_LABEL, QUERY_SOURCE_ORIGINS, STEP_LABEL, getSettings, saveSettings,
} from '../shared/settings.ts'
import type { HistoryPoint, Job, LogEntry, Stats } from '../shared/storage.ts'
import { KEYS, getLocal } from '../shared/storage.ts'
import { send, type Command } from '../shared/messages.ts'
import { dailyGains } from '../core/history.ts'
import { backupFileName, makeBackup, readBackup } from '../core/backup.ts'
import { applyTheme, h, mount, watchStorage } from './dom.ts'
import { balanceCard, planCard, progressCard } from './today.ts'

const overview = document.getElementById('overview')!
const settingsRoot = document.getElementById('settings')!
const logRoot = document.getElementById('log')!
let logFilter: 'all' | 'problems' = 'all'
let notice = ''

async function command(cmd: Command): Promise<void> {
  const reply = await send(cmd).catch((e) => ({ ok: false, error: String(e) }))
  notice = reply.ok ? '' : reply.error || 'Something went wrong.'
  void renderOverview()
}

// ---- overview -------------------------------------------------------------

function historyChart(history: HistoryPoint[]): HTMLElement {
  const gains = dailyGains(history).slice(-30)
  if (gains.length < 2) {
    return h('p', { class: 'muted small' }, 'The chart fills in as the routine reads your balance on different days.')
  }
  const w = 560
  const hgt = 140
  const max = Math.max(1, ...gains.map((g) => Math.abs(g.gain)))
  const bw = w / gains.length
  const ns = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(ns, 'svg')
  svg.setAttribute('viewBox', `0 0 ${w} ${hgt}`)
  svg.setAttribute('class', 'chart')
  svg.setAttribute('role', 'img')
  svg.setAttribute('aria-label', `Daily points change over the last ${gains.length} recorded days`)
  const base = hgt - 18
  gains.forEach((g, i) => {
    const barH = Math.max(1, (Math.abs(g.gain) / max) * (base - 6))
    const rect = document.createElementNS(ns, 'rect')
    rect.setAttribute('x', String(i * bw + 2))
    rect.setAttribute('width', String(Math.max(2, bw - 4)))
    rect.setAttribute('y', String(base - barH))
    rect.setAttribute('height', String(barH))
    rect.setAttribute('rx', '2')
    rect.setAttribute('class', g.gain >= 0 ? 'gain' : 'drop')
    const title = document.createElementNS(ns, 'title')
    title.textContent = `${g.day}: ${g.gain >= 0 ? '+' : ''}${g.gain.toLocaleString()}`
    rect.appendChild(title)
    svg.appendChild(rect)
  })
  const axis = document.createElementNS(ns, 'line')
  axis.setAttribute('x1', '0'); axis.setAttribute('x2', String(w))
  axis.setAttribute('y1', String(base)); axis.setAttribute('y2', String(base))
  axis.setAttribute('class', 'axis')
  svg.appendChild(axis)
  for (const [i, anchor] of [[0, 'start'], [gains.length - 1, 'end']] as const) {
    const t = document.createElementNS(ns, 'text')
    t.setAttribute('x', String(anchor === 'start' ? 0 : w))
    t.setAttribute('y', String(hgt - 4))
    t.setAttribute('text-anchor', anchor)
    t.textContent = gains[i].day.slice(5)
    svg.appendChild(t)
  }
  const wrap = h('div')
  wrap.appendChild(svg)
  return wrap
}

async function renderOverview(): Promise<void> {
  const [settings, stats, history, job] = await Promise.all([
    getSettings(),
    getLocal<Stats | null>(KEYS.stats, null),
    getLocal<HistoryPoint[]>(KEYS.history, []),
    getLocal<Job | null>(KEYS.job, null),
  ])
  applyTheme(settings.appearance, settings.accent)
  mount(overview,
    h('div', { class: 'run-row' },
      job
        ? h('button', { class: 'primary danger', onclick: () => command({ type: 'stop' }) }, 'Stop')
        : h('button', { class: 'primary', onclick: () => command({ type: 'runRoutine' }) }, 'Run routine'),
      h('button', { class: 'secondary', disabled: !!job, onclick: () => command({ type: 'refreshStats' }) }, 'Refresh stats')),
    notice ? h('p', { class: 'error', role: 'alert' }, notice) : null,
    h('div', { class: 'grid' },
      h('div', { class: 'col' },
        balanceCard(stats, history, settings),
        h('section', { class: 'card' }, h('h2', null, 'Points per day'), historyChart(history))),
      h('div', { class: 'col' }, planCard(settings, stats, job), progressCard(stats))))
}

// ---- settings -------------------------------------------------------------

type Patch = Partial<Settings>
async function save(patch: Patch): Promise<void> {
  await saveSettings(patch)
  flash('Saved')
}

function flash(text: string): void {
  const el = document.getElementById('flash')!
  el.textContent = text
  el.classList.add('show')
  setTimeout(() => el.classList.remove('show'), 1200)
}

function field(label: string, control: HTMLElement, hint?: string): HTMLElement {
  return h('label', { class: 'field' }, h('span', { class: 'field-label' }, label), control, hint ? h('span', { class: 'hint' }, hint) : null)
}

function toggle(label: string, value: boolean, onChange: (v: boolean) => void, hint?: string): HTMLElement {
  return h('label', { class: 'toggle' },
    h('input', { type: 'checkbox', checked: value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).checked) }),
    h('span', null, label, hint ? h('span', { class: 'hint' }, hint) : null))
}

function number(value: number, min: number, max: number, onChange: (v: number) => void): HTMLInputElement {
  return h('input', { type: 'number', value: String(value), min: String(min), max: String(max),
    onchange: (e: Event) => onChange(Number((e.target as HTMLInputElement).value)) })
}

function timeInput(value: string, onChange: (v: string) => void): HTMLInputElement {
  return h('input', { type: 'time', value, onchange: (e: Event) => onChange((e.target as HTMLInputElement).value) })
}

function select<T extends string>(value: T, options: [T, string][], onChange: (v: T) => void): HTMLSelectElement {
  return h('select', { onchange: (e: Event) => onChange((e.target as HTMLSelectElement).value as T) },
    ...options.map(([v, label]) => h('option', { value: v, selected: v === value }, label)))
}

function move<T>(list: T[], index: number, by: number): T[] {
  const next = [...list]
  const to = index + by
  if (to < 0 || to >= next.length) return next
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

function orderList<T extends string>(order: T[], label: (id: T) => string, enabled: (id: T) => boolean,
  setEnabled: (id: T, on: boolean) => void, setOrder: (next: T[]) => void): HTMLElement {
  return h('ol', { class: 'order' }, ...order.map((id, i) =>
    h('li', null,
      h('label', { class: 'toggle inline' },
        h('input', { type: 'checkbox', checked: enabled(id), onchange: (e: Event) => setEnabled(id, (e.target as HTMLInputElement).checked) }),
        h('span', null, label(id))),
      h('span', { class: 'order-btns' },
        h('button', { class: 'mini', disabled: i === 0, 'aria-label': `Move ${label(id)} up`, onclick: () => setOrder(move(order, i, -1)) }, '↑'),
        h('button', { class: 'mini', disabled: i === order.length - 1, 'aria-label': `Move ${label(id)} down`, onclick: () => setOrder(move(order, i, 1)) }, '↓')))))
}

async function setSource(s: Settings, id: QuerySourceId, on: boolean): Promise<void> {
  const origin = QUERY_SOURCE_ORIGINS[id]
  if (on && origin) {
    const granted = await chrome.permissions.request({ origins: [origin] })
    if (!granted) { flash('Permission declined'); await renderSettings(); return }
  }
  if (!on && origin) await chrome.permissions.remove({ origins: [origin] }).catch(() => false)
  const enabled = new Set(s.querySources)
  if (on) enabled.add(id); else enabled.delete(id)
  await save({ querySources: sourceOrder(s).filter((x) => enabled.has(x)) })
  await renderSettings()
}

// Enabled sources first in their saved order, then the disabled ones.
function sourceOrder(s: Settings): QuerySourceId[] {
  return [...s.querySources, ...QUERY_SOURCE_IDS.filter((id) => !s.querySources.includes(id))]
}

async function renderSettings(): Promise<void> {
  const s = await getSettings()
  const rerender = async (patch: Patch) => { await save(patch); await renderSettings() }
  mount(settingsRoot,
    h('section', { class: 'card' },
      h('h2', null, 'Routine steps'),
      h('p', { class: 'hint' }, 'Turn steps on or off and set their order. The stats read always runs first, because every skip decision depends on it.'),
      orderList<StepId>(s.stepOrder, (id) => STEP_LABEL[id], (id) => s.steps[id],
        (id, on) => void rerender({ steps: { ...s.steps, [id]: on } }), (next) => void rerender({ stepOrder: next })),
      h('div', { class: 'row' },
        field('Daily set tiles', number(s.dailySetMax, 0, 10, (v) => void save({ dailySetMax: v })), '0 opens all'),
        field('Keep-earning tiles', number(s.keepEarningMax, 0, 20, (v) => void save({ keepEarningMax: v })), '0 opens all'))),

    h('section', { class: 'card' },
      h('h2', null, 'Searches'),
      field('Mode', select(s.searchMode, [['auto', 'Automatic: only what today still needs'], ['fixed', 'Fixed count']], (v) => void rerender({ searchMode: v }))),
      h('div', { class: 'row' },
        field(s.searchMode === 'auto' ? 'Fallback count' : 'Searches per run', number(s.searchCount, 1, 60, (v) => void save({ searchCount: v })),
          s.searchMode === 'auto' ? 'Used when progress cannot be read' : undefined),
        field('Min pause (s)', number(s.minDelaySec, 2, 300, (v) => void save({ minDelaySec: v }))),
        field('Max pause (s)', number(s.maxDelaySec, 2, 600, (v) => void save({ maxDelaySec: v })))),
      h('h3', null, 'Where queries come from'),
      h('p', { class: 'hint' }, 'Wikipedia and Google Trends ask for access to that one site when you turn them on.'),
      orderList<QuerySourceId>(sourceOrder(s), (id) => QUERY_SOURCE_LABEL[id], (id) => s.querySources.includes(id),
        (id, on) => void setSource(s, id, on),
        (next) => void rerender({ querySources: next.filter((id) => s.querySources.includes(id)) }))),

    h('section', { class: 'card' },
      h('h2', null, 'Automation'),
      toggle('Run when the browser starts', s.runOnStartup, (v) => void rerender({ runOnStartup: v })),
      s.runOnStartup ? h('div', { class: 'indent' },
        toggle('Only once per day', s.oncePerDay, (v) => void save({ oncePerDay: v })),
        toggle('Ask first, with a countdown notification', s.confirmStartup, (v) => void rerender({ confirmStartup: v })),
        s.confirmStartup ? field('Countdown (s)', number(s.confirmDelaySec, 30, 300, (v) => void save({ confirmDelaySec: v }))) : null) : null,
      toggle('Daily scheduled run', s.scheduleEnabled, (v) => void rerender({ scheduleEnabled: v }),
        'Runs at this time, or on the next wake if the browser was closed'),
      s.scheduleEnabled ? h('div', { class: 'indent' }, field('Time', timeInput(s.scheduleTime, (v) => void save({ scheduleTime: v })))) : null,
      toggle('Evening reminder', s.nudgeEnabled, (v) => void rerender({ nudgeEnabled: v }), 'Only when something is still open'),
      s.nudgeEnabled ? h('div', { class: 'indent' }, field('Time', timeInput(s.nudgeTime, (v) => void save({ nudgeTime: v })))) : null,
      toggle('Background search rounds', s.prowlEnabled, (v) => void rerender({ prowlEnabled: v }),
        '2 to 5 searches at random intervals until the search cap is reached'),
      s.prowlEnabled ? h('div', { class: 'indent row' },
        field('Min wait (min)', number(s.prowlMinMin, 5, 240, (v) => void save({ prowlMinMin: v }))),
        field('Max wait (min)', number(s.prowlMaxMin, 5, 480, (v) => void save({ prowlMaxMin: v })))) : null),

    h('section', { class: 'card' },
      h('h2', null, 'Workspace and look'),
      field('Where the routine works', select(s.workWindow, [['separate', 'Its own window, closed when done'], ['current', 'A tab in my current window']], (v) => void save({ workWindow: v }))),
      h('div', { class: 'row' },
        field('Points goal', number(s.goalPoints, 0, 10_000_000, (v) => void save({ goalPoints: v })), '0 hides the goal'),
        field('Appearance', select(s.appearance, [['system', 'Follow system'], ['light', 'Light'], ['dark', 'Dark']], (v) => void save({ appearance: v }))),
        field('Accent', h('input', { type: 'color', value: s.accent, onchange: (e: Event) => void save({ accent: (e.target as HTMLInputElement).value }) })))),

    h('section', { class: 'card' },
      h('h2', null, 'Data'),
      h('div', { class: 'chip-row' },
        h('button', { class: 'secondary', onclick: async () => { await chrome.storage.sync.set({ settings: DEFAULT_SETTINGS }); flash('Defaults restored'); await renderSettings() } }, 'Restore default settings'),
        h('button', { class: 'secondary', onclick: () => command({ type: 'resetHistory' }).then(() => flash('History cleared')) }, 'Clear points history'),
        h('button', { class: 'secondary', onclick: exportBackup }, 'Export backup'),
        h('button', { class: 'secondary', onclick: () => importInput.click() }, 'Import backup'),
        h('button', { class: 'secondary', onclick: copyDiagnostics }, 'Copy diagnostics')),
      h('p', { class: 'hint' }, 'A backup holds your settings and points history, nothing about your account.')))
}

// A file input kept outside the re-rendered settings, so a pick survives a re-render.
const importInput = h('input', { type: 'file', accept: 'application/json,.json', hidden: true,
  onchange: async (e: Event) => {
    const input = e.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const { settings, history } = readBackup(await file.text())
      await chrome.storage.sync.set({ settings })
      if (history.length) await chrome.storage.local.set({ [KEYS.history]: history })
      flash('Backup restored')
      await renderSettings()
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Could not read that file')
    }
  } }) as HTMLInputElement
document.body.append(importInput)

async function exportBackup(): Promise<void> {
  const backup = makeBackup(await getSettings(), await getLocal<HistoryPoint[]>(KEYS.history, []), chrome.runtime.getManifest().version)
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }))
  const a = h('a', { href: url, download: backupFileName() }) as HTMLAnchorElement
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
    settings: await getSettings(),
    ...data,
    log: (await getLocal<LogEntry[]>(KEYS.log, [])).slice(-60),
  }
  await navigator.clipboard.writeText(JSON.stringify(report, null, 2))
  flash('Diagnostics copied')
}

// ---- log ------------------------------------------------------------------

async function renderLog(): Promise<void> {
  const entries = await getLocal<LogEntry[]>(KEYS.log, [])
  const shown = (logFilter === 'problems' ? entries.filter((e) => e.level === 'warn' || e.level === 'error') : entries).slice().reverse()
  mount(logRoot,
    h('section', { class: 'card' },
      h('div', { class: 'card-head' },
        h('h2', null, 'Activity'),
        h('div', { class: 'chip-row' },
          select(logFilter, [['all', 'Everything'], ['problems', 'Problems only']], (v) => { logFilter = v; void renderLog() }),
          h('button', { class: 'mini', onclick: async () => {
            await navigator.clipboard.writeText(shown.map((e) => `${new Date(e.at).toISOString()} [${e.level}] ${e.text}`).join('\n'))
            flash('Log copied')
          } }, 'Copy'),
          h('button', { class: 'mini', onclick: () => command({ type: 'clearLog' }) }, 'Clear'))),
      shown.length
        ? h('ul', { class: 'log tall' }, ...shown.map((e) =>
          h('li', { class: e.level }, h('time', null, new Date(e.at).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })), ' ', e.text)))
        : h('p', { class: 'muted small' }, 'No entries.')))
}

watchStorage([KEYS.stats, KEYS.job, KEYS.history, 'settings'], () => void renderOverview())
watchStorage([KEYS.log], () => void renderLog())
void renderOverview()
void renderSettings()
void renderLog()
