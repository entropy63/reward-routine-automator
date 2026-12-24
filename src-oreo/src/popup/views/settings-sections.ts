// The Settings tab is a stack of expandable sections. This file is the pure
// part: which sections exist, the one-line state each shows under its name,
// and how the open/closed choice is stored on this device. No React, no chrome.
import type { Settings } from '../../shared/settings.ts'
import { parseTimeOfDay, to12Hour } from '../../background/pure/schedule.ts'

export const SECTION_IDS = ['appearance', 'automatic', 'searches', 'tasks', 'goals', 'controls', 'backup', 'advanced'] as const
export type SectionId = (typeof SECTION_IDS)[number]

export const SECTION_TITLE: Record<SectionId, string> = {
  appearance: 'Appearance',
  automatic: 'Automatic runs',
  searches: 'Searches',
  tasks: 'Tasks and tabs',
  goals: 'Goals and rewards',
  controls: 'Popup and controls',
  backup: 'Backup and diagnostics',
  advanced: 'Advanced',
}

export const THEME_LABEL: Record<string, string> = {
  oreo: 'Oreo',
  catppuccin: 'Catppuccin',
  geist: 'Geist',
  primer: 'Primer',
  nord: 'Nord',
  dracula: 'Dracula',
  tokyo: 'Tokyo Night',
  gruvbox: 'Gruvbox',
  rose: 'Rosé Pine',
}

const MODE_LABEL: Record<string, string> = { light: 'Light', dark: 'Dark', auto: 'Auto' }

const cap = (s: string): string => (s ? s[0].toUpperCase() + s.slice(1) : s)

function clock(time: string): string {
  const mins = parseTimeOfDay(time) ?? 9 * 60
  const f = to12Hour(mins)
  return `${f.hour}:${String(f.minute).padStart(2, '0')} ${f.meridiem}`
}

// The short line under each section's name: what is on right now.
export function summarize(id: SectionId, s: Settings): string {
  switch (id) {
    case 'appearance':
      return [THEME_LABEL[s.theme] ?? cap(s.theme), MODE_LABEL[s.appearance] ?? cap(s.appearance), s.background === 'none' ? 'No backdrop' : cap(s.background)].join(' · ')
    case 'automatic': {
      const on: string[] = []
      if (s.startupEnabled) on.push('Browser start')
      if (s.scheduledRunEnabled) on.push(`Daily ${clock(s.scheduledRunTime)}`)
      if (s.quietHoursEnabled) on.push('Quiet hours')
      return on.length ? on.join(' · ') : 'Manual runs only'
    }
    case 'searches': {
      const batch = s.rightSizeSearchBatch ? 'Auto batch' : `${s.searchesPerBatch} per batch`
      return `${s.randomSearchEnabled ? 'Prowl on' : 'Prowl off'} · ${batch} · ${s.minDelaySec}–${s.maxDelaySec}s`
    }
    case 'tasks':
      return `Daily set ${s.dailySetMaxTiles} · Keep earning ${s.keepEarningMaxTiles === 0 ? 'all' : s.keepEarningMaxTiles} · Close ${s.tabCloseMode === 'perStep' ? 'per step' : 'at end'}`
    case 'goals':
      return `${s.runsPerDay} ${s.runsPerDay === 1 ? 'run' : 'runs'}/day · Bing sync ${s.syncBingGoal ? 'on' : 'off'} · Restock ${s.restockWatcherEnabled ? 'on' : 'off'}`
    case 'controls': {
      const bits = [`Shortcuts ${s.shortcutsEnabled ? 'on' : 'off'}`, s.popupHeight ? `${s.popupHeight}px tall` : 'Default height']
      if (s.mouseEscapeEnabled) bits.push('Mouse escape on')
      return bits.join(' · ')
    }
    case 'backup':
      return 'Export, restore, diagnostics'
    case 'advanced': {
      const on: string[] = []
      if (s.developerOptionsEnabled) on.push('Developer')
      if (s.experimentalFeatures) on.push('Experimental')
      return on.length ? `${on.join(' + ')} on` : 'Developer and experimental, off'
    }
  }
}

// Which sections are open is remembered per device (localStorage, not synced:
// a tall laptop popup and a small one don't need to agree). First visit: all
// closed. Unknown ids (an old build's) are dropped.
export const OPEN_KEY = 'oreo.settingsOpen'

export function parseOpen(raw: string | null | undefined): SectionId[] {
  if (!raw) return []
  try {
    const value: unknown = JSON.parse(raw)
    if (!Array.isArray(value)) return []
    return SECTION_IDS.filter((id) => value.includes(id))
  } catch {
    return []
  }
}

export const serializeOpen = (open: readonly SectionId[]): string => JSON.stringify(SECTION_IDS.filter((id) => open.includes(id)))
