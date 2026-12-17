// The settings sheet. Built once; every control registers how to show the
// current value, and a storage change re-syncs the controls in place, so a
// save never rebuilds the form, steals focus or loses a half-typed number.

import type { QuerySourceId, Settings, StepId } from '../shared/settings.ts'
import {
  QUERY_SOURCE_IDS, QUERY_SOURCE_LABEL, QUERY_SOURCE_ORIGINS, STEP_LABEL, saveSettings,
} from '../shared/settings.ts'
import { flash, h, icon } from './dom.ts'

type Patch = Partial<Settings>
type Sync = (s: Settings) => void

const syncs: Sync[] = []
let current: Settings

export function syncSettingsForm(s: Settings): void {
  current = s
  for (const sync of syncs) sync(s)
}

async function save(patch: Patch, note = 'Saved'): Promise<Settings> {
  const next = await saveSettings(patch)
  flash(note)
  return next
}

let uid = 0
const nextId = (prefix: string) => `${prefix}-${++uid}`

// ---- rows -------------------------------------------------------------------

function row(label: string, hint: string | null, control: HTMLElement, opts: { id?: string; cls?: string } = {}): HTMLElement {
  const id = opts.id ?? nextId('f')
  const hintId = hint ? `${id}-hint` : undefined
  const target = control.matches('input, select') ? control : control.querySelector('input, select')
  if (target && !target.id) target.id = id
  if (target && hintId) target.setAttribute('aria-describedby', hintId)
  const isGroup = control.getAttribute('role') === 'radiogroup'
  if (isGroup) control.setAttribute('aria-labelledby', `${id}-label`)
  return h('div', { class: `row${opts.cls ? ' ' + opts.cls : ''}` },
    h('div', { class: 'row-text' },
      isGroup
        ? h('span', { class: 'row-label', id: `${id}-label` }, label)
        : h('label', { class: 'row-label', for: target?.id ?? id }, label),
      hint ? h('p', { class: 'row-hint', id: hintId }, hint) : null),
    h('div', { class: 'row-control' }, control))
}

function switchControl(get: (s: Settings) => boolean, set: (on: boolean) => Patch): HTMLInputElement {
  const input = h('input', { type: 'checkbox', role: 'switch', class: 'switch' })
  input.addEventListener('change', () => void save(set(input.checked)))
  syncs.push((s) => { input.checked = get(s) })
  return input
}

function numberControl(get: (s: Settings) => number, set: (v: number) => Patch, min: number, max: number, unit: string, aria?: string): HTMLElement {
  const input = h('input', { type: 'number', inputmode: 'numeric', min: String(min), max: String(max), step: '1', class: 'num-input', 'aria-label': aria })
  input.addEventListener('change', async () => {
    const value = Number(input.value)
    if (input.value === '' || !Number.isFinite(value)) { input.value = String(get(current)); return }
    const next = await save(set(value))
    input.value = String(get(next)) // shows the clamped value
  })
  syncs.push((s) => { if (document.activeElement !== input) input.value = String(get(s)) })
  return h('span', { class: 'num' }, input, unit ? h('span', { class: 'unit', 'aria-hidden': 'true' }, unit) : null)
}

function timeControl(get: (s: Settings) => string, set: (v: string) => Patch, aria?: string): HTMLInputElement {
  const input = h('input', { type: 'time', class: 'time-input', step: '60', 'aria-label': aria })
  input.addEventListener('change', () => { if (input.value) void save(set(input.value)) })
  syncs.push((s) => { if (document.activeElement !== input) input.value = get(s) })
  return input
}

function segmented<T extends string>(name: string, options: [T, string][], get: (s: Settings) => T, set: (v: T) => Patch): HTMLElement {
  const inputs = options.map(([value, label]) => {
    const input = h('input', { type: 'radio', name, value })
    input.addEventListener('change', () => { if (input.checked) void save(set(value)) })
    return h('label', { class: 'seg' }, input, h('span', null, label))
  })
  syncs.push((s) => {
    for (const l of inputs) {
      const input = l.querySelector('input')!
      input.checked = input.value === get(s)
    }
  })
  return h('div', { class: 'segmented', role: 'radiogroup' }, ...inputs)
}

// Shows a block only when a setting it depends on is on; when it is
// off the block stays visible but disabled, with a reason.
function dependsOn(block: HTMLFieldSetElement, active: (s: Settings) => boolean): HTMLFieldSetElement {
  syncs.push((s) => {
    const on = active(s)
    block.disabled = !on
    block.classList.toggle('inactive', !on)
  })
  return block
}

// ---- ordered lists (steps, query sources) ------------------------------------

function move<T>(list: T[], index: number, by: number): T[] {
  const next = [...list]
  const to = index + by
  if (to < 0 || to >= next.length) return next
  ;[next[index], next[to]] = [next[to], next[index]]
  return next
}

interface OrderSpec<T extends string> {
  label: string
  order: (s: Settings) => T[]
  name: (id: T) => string
  enabled: (s: Settings, id: T) => boolean
  pinned?: T // always first: shown first, never moved, nothing moves above it
  setEnabled: (s: Settings, id: T, on: boolean) => Promise<void> | void
  setOrder: (s: Settings, next: T[]) => Promise<void> | void
}

function orderList<T extends string>(spec: OrderSpec<T>): HTMLElement {
  const list = h('ol', { class: 'order', 'aria-label': spec.label })
  let key = ''
  let refocus: string | null = null
  const shown = (s: Settings): T[] => {
    const order = spec.order(s)
    const pin = spec.pinned
    return pin && order.includes(pin) ? [pin, ...order.filter((id) => id !== pin)] : order
  }
  const render = (s: Settings) => {
    const order = shown(s)
    const first = spec.pinned && order[0] === spec.pinned ? 1 : 0
    const next = JSON.stringify(order.map((id) => [id, spec.enabled(s, id)]))
    if (next === key) return
    key = next
    list.replaceChildren(...order.map((id, i) => {
      const name = spec.name(id)
      const box = h('input', { type: 'checkbox', checked: spec.enabled(s, id) })
      box.addEventListener('change', () => void spec.setEnabled(current, id, box.checked))
      const btn = (dir: -1 | 1) => h('button', {
        type: 'button', class: 'btn btn-quiet btn-sm order-move', 'data-move': `${id}:${dir}`,
        disabled: dir < 0 ? i <= first : i === order.length - 1,
        'aria-label': `Move ${name} ${dir < 0 ? 'up' : 'down'}`,
        onclick: () => { refocus = `${id}:${dir}`; void spec.setOrder(current, move(shown(current), i, dir)) },
      }, icon(dir < 0 ? 'up' : 'down', 15))
      const pinned = first === 1 && i === 0
      return h('li', { class: `order-item${box.checked ? '' : ' off'}` },
        h('span', { class: 'order-pos figure', 'aria-hidden': 'true' }, String(i + 1)),
        h('label', { class: 'order-name' }, box, h('span', null, name)),
        pinned ? h('span', { class: 'order-fixed' }, 'Always first') : h('span', { class: 'order-moves' }, btn(-1), btn(1)))
    }))
    if (refocus) {
      const target = list.querySelector<HTMLButtonElement>(`[data-move="${refocus}"]`)
      const fallback = list.querySelector<HTMLButtonElement>(`[data-move^="${refocus.split(':')[0]}:"]:not(:disabled)`)
      ;(target && !target.disabled ? target : fallback)?.focus()
      refocus = null
    }
  }
  syncs.push(render)
  return list
}

// Sources outside bing.com need their site's permission, asked for when the
// source is turned on (the request must run inside the click).
async function setSource(s: Settings, id: QuerySourceId, on: boolean): Promise<void> {
  const origin = QUERY_SOURCE_ORIGINS[id]
  if (on && origin) {
    const granted = await chrome.permissions.request({ origins: [origin] }).catch(() => false)
    if (!granted) {
      flash(`${QUERY_SOURCE_LABEL[id]} needs access to its site; nothing changed`)
      syncSettingsForm(current)
      return
    }
  }
  if (!on && origin) await chrome.permissions.remove({ origins: [origin] }).catch(() => false)
  const enabled = new Set(s.querySources)
  if (on) enabled.add(id)
  else enabled.delete(id)
  if (!enabled.size) {
    flash('Keep at least one source turned on')
    syncSettingsForm(current)
    return
  }
  await save({ querySources: sourceOrder(s).filter((x) => enabled.has(x)) })
}

// Enabled sources first in their saved order, then the rest.
function sourceOrder(s: Settings): QuerySourceId[] {
  return [...s.querySources, ...QUERY_SOURCE_IDS.filter((id) => !s.querySources.includes(id))]
}

// ---- accent ----------------------------------------------------------------------

export const ACCENTS: [string, string][] = [
  ['#f2a20c', 'Honey'],
  ['#2f9e6b', 'Clover'],
  ['#2f7fd8', 'Sky'],
  ['#8a63d2', 'Heather'],
  ['#d6457a', 'Rose'],
]

function accentControl(): HTMLElement {
  const swatches = ACCENTS.map(([hex, name]) => h('button', {
    type: 'button', class: 'swatch', style: `--swatch:${hex}`, title: name, 'aria-label': name, 'data-hex': hex,
    onclick: () => void save({ accent: hex }),
  }))
  const custom = h('input', { type: 'color', class: 'swatch-custom', 'aria-label': 'Custom colour' })
  custom.addEventListener('change', () => void save({ accent: custom.value }))
  syncs.push((s) => {
    const value = s.accent.toLowerCase()
    for (const b of swatches) b.setAttribute('aria-pressed', String(b.dataset.hex === value))
    custom.value = value
    custom.closest('.swatch-custom-wrap')?.classList.toggle('chosen', !ACCENTS.some(([hex]) => hex === value))
  })
  return h('div', { class: 'swatches', role: 'group', 'aria-label': 'Accent colour' },
    ...swatches, h('label', { class: 'swatch-custom-wrap', title: 'Pick any colour' }, custom, h('span', null, 'Custom')))
}

// ---- the sheet -------------------------------------------------------------------

function group(id: string, title: string, intro: string, ...rows: (HTMLElement | null)[]): HTMLElement {
  return h('section', { class: 'sheet-group', id, 'aria-labelledby': `${id}-title` },
    h('div', { class: 'group-intro' }, h('h2', { id: `${id}-title` }, title), h('p', null, intro)),
    h('div', { class: 'group-rows' }, ...rows))
}

function fieldset(legend: string, ...rows: HTMLElement[]): HTMLFieldSetElement {
  return h('fieldset', { class: 'sub' }, h('legend', { class: 'visually-hidden' }, legend), ...rows)
}

function note(text: string, cls = ''): HTMLElement {
  return h('p', { class: `row-note ${cls}` }, text)
}

export function buildSettingsForm(data: HTMLElement): HTMLElement {
  const searchCountHint = h('p', { class: 'row-hint' })
  syncs.push((s) => {
    searchCountHint.textContent = s.searchMode === 'auto'
      ? 'Used only when today’s search points cannot be read.'
      : 'Searches in every run.'
  })
  const searchCountLabel = h('span')
  syncs.push((s) => { searchCountLabel.textContent = s.searchMode === 'auto' ? 'Fallback count' : 'Searches per run' })

  const countRow = row('', null, numberControl((s) => s.searchCount, (v) => ({ searchCount: v }), 1, 60, 'searches'))
  countRow.querySelector('.row-label')!.replaceChildren(searchCountLabel)
  countRow.querySelector('.row-text')!.append(searchCountHint)

  const prowlBlock = dependsOn(fieldset('Background round timing and quiet hours',
    row('Wait between rounds', 'A random wait between these two values.',
      h('span', { class: 'pair' },
        numberControl((s) => s.prowlMinMin, (v) => ({ prowlMinMin: v }), 5, 240, 'min', 'Shortest wait in minutes'),
        h('span', { class: 'pair-to' }, 'to'),
        numberControl((s) => s.prowlMaxMin, (v) => ({ prowlMaxMin: v }), 5, 480, 'min', 'Longest wait in minutes'))),
    row('Quiet hours', 'No background search rounds during these hours.',
      switchControl((s) => s.quietHoursEnabled, (on) => ({ quietHoursEnabled: on }))),
    dependsOn(fieldset('Quiet hours window',
      row('Quiet from', null,
        h('span', { class: 'pair' },
          timeControl((s) => s.quietStart, (v) => ({ quietStart: v }), 'Quiet hours start'),
          h('span', { class: 'pair-to' }, 'to'),
          timeControl((s) => s.quietEnd, (v) => ({ quietEnd: v }), 'Quiet hours end')), { cls: 'nested' })),
    (s) => s.prowlEnabled && s.quietHoursEnabled)), (s) => s.prowlEnabled)
  const prowlOffNote = note('Turn on background rounds to use these.', 'when-off')
  syncs.push((s) => { prowlOffNote.hidden = s.prowlEnabled })

  const sheet = h('div', { class: 'sheet-groups' },
    group('settings-routine', 'Routine', 'Which steps run, and in what order.',
      h('div', { class: 'row stack' },
        h('div', { class: 'row-text' },
          h('span', { class: 'row-label', id: 'steps-label' }, 'Steps'),
          h('p', { class: 'row-hint' }, 'Turn steps on or off and set their order. Read stats always runs first, because every skip decision depends on what it reads.')),
        orderList<StepId>({
          label: 'Routine steps',
          order: (s) => s.stepOrder,
          name: (id) => STEP_LABEL[id],
          enabled: (s, id) => s.steps[id],
          pinned: 'stats',
          setEnabled: (s, id, on) => void save({ steps: { ...s.steps, [id]: on } }),
          setOrder: (_s, next) => void save({ stepOrder: next }),
        })),
      row('Daily set activities', 'How many to open. 0 opens all of them.',
        numberControl((s) => s.dailySetMax, (v) => ({ dailySetMax: v }), 0, 10, '')),
      row('Keep-earning activities', 'How many to open. 0 opens every open one.',
        numberControl((s) => s.keepEarningMax, (v) => ({ keepEarningMax: v }), 0, 20, ''))),

    group('settings-searches', 'Searches', 'How many, how fast, and where the words come from.',
      row('Mode', 'Automatic reads today’s search points, runs only the searches still missing, then checks again.',
        segmented('searchMode', [['auto', 'Automatic'], ['fixed', 'Fixed count']], (s) => s.searchMode, (v) => ({ searchMode: v }))),
      countRow,
      row('Pause between searches', 'A random pause between these two values.',
        h('span', { class: 'pair' },
          numberControl((s) => s.minDelaySec, (v) => ({ minDelaySec: v }), 2, 300, 's', 'Shortest pause in seconds'),
          h('span', { class: 'pair-to' }, 'to'),
          numberControl((s) => s.maxDelaySec, (v) => ({ maxDelaySec: v }), 2, 600, 's', 'Longest pause in seconds'))),
      h('div', { class: 'row stack' },
        h('div', { class: 'row-text' },
          h('span', { class: 'row-label' }, 'Where queries come from'),
          h('p', { class: 'row-hint' }, 'Tried in this order. Wikipedia, Google Trends and Random facts ask for access to that one site when you turn them on.')),
        orderList<QuerySourceId>({
          label: 'Query sources',
          order: sourceOrder,
          name: (id) => QUERY_SOURCE_LABEL[id],
          enabled: (s, id) => s.querySources.includes(id),
          setEnabled: setSource,
          setOrder: (s, next) => void save({ querySources: next.filter((id) => s.querySources.includes(id)) }),
        }))),

    group('settings-start', 'Browser start', 'Run the routine when the browser opens.',
      row('Run when the browser starts', null, switchControl((s) => s.runOnStartup, (on) => ({ runOnStartup: on }))),
      dependsOn(fieldset('Browser start options',
        row('Only once a day', 'Skip it when the routine already ran today.',
          switchControl((s) => s.oncePerDay, (on) => ({ oncePerDay: on }))),
        row('Ask first', 'A notification counts down; start now or skip today from it.',
          switchControl((s) => s.confirmStartup, (on) => ({ confirmStartup: on }))),
        dependsOn(fieldset('Countdown',
          row('Countdown', null, numberControl((s) => s.confirmDelaySec, (v) => ({ confirmDelaySec: v }), 30, 300, 's'), { cls: 'nested' })),
        (s) => s.runOnStartup && s.confirmStartup)), (s) => s.runOnStartup)),

    group('settings-schedule', 'Schedule', 'A daily run and an evening reminder.',
      row('Daily run', 'Runs at this time, or at the next browser start if it was closed then.',
        h('span', { class: 'pair' },
          switchControl((s) => s.scheduleEnabled, (on) => ({ scheduleEnabled: on })),
          dependsOn(fieldset('Daily run time', timeControl((s) => s.scheduleTime, (v) => ({ scheduleTime: v }), 'Daily run time')), (s) => s.scheduleEnabled))),
      row('Evening reminder', 'A notification at this time, only when something is still open.',
        h('span', { class: 'pair' },
          switchControl((s) => s.nudgeEnabled, (on) => ({ nudgeEnabled: on })),
          dependsOn(fieldset('Reminder time', timeControl((s) => s.nudgeTime, (v) => ({ nudgeTime: v }), 'Reminder time')), (s) => s.nudgeEnabled)))),

    group('settings-background', 'Background rounds', 'Small search rounds through the day until the search cap is reached.',
      row('Background search rounds', '2 to 5 searches at a time, at random intervals.',
        switchControl((s) => s.prowlEnabled, (on) => ({ prowlEnabled: on }))),
      prowlOffNote,
      prowlBlock),

    group('settings-workspace', 'Workspace', 'Where the routine opens its pages.',
      row('Where the routine works', 'Its own window leaves your tabs alone, and closing it stops the run.',
        segmented('workWindow', [['separate', 'Its own window'], ['current', 'A tab here']], (s) => s.workWindow, (v) => ({ workWindow: v })))),

    group('settings-look', 'Goal and look', 'A points goal, light or dark, and the accent colour.',
      row('Points goal', 'Shows progress and a forecast on the overview. 0 hides it.',
        numberControl((s) => s.goalPoints, (v) => ({ goalPoints: v }), 0, 10_000_000, 'points')),
      row('Appearance', null,
        segmented('appearance', [['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], (s) => s.appearance, (v) => ({ appearance: v }))),
      row('Accent colour', 'Buttons, progress and the comb.', accentControl())),

    group('settings-data', 'Backup and data', 'Your settings and points history. Nothing about your account.', data))

  return sheet
}
