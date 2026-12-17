// The routine plan: which steps will run and which will be skipped, with the
// reason. The popup's "if you run it now" preview and the worker's routine use
// this same function, so the preview cannot disagree with the run.

import type { Settings, StepId } from '../shared/settings.ts'
import { STEP_LABEL } from '../shared/settings.ts'
import type { Stats } from '../shared/storage.ts'
import { searchesNeeded, stepSkipReason } from './verdicts.ts'

export interface PlanItem {
  step: StepId
  label: string
  action: 'run' | 'skip' | 'off'
  note: string
}

export function buildPlan(settings: Settings, stats: Stats | null, now: Date = new Date()): PlanItem[] {
  return settings.stepOrder.map((step) => {
    const label = STEP_LABEL[step]
    if (!settings.steps[step]) return { step, label, action: 'off', note: 'turned off' }
    const skip = stepSkipReason(step, stats, now)
    if (skip) return { step, label, action: 'skip', note: skip }
    return { step, label, action: 'run', note: runNote(step, settings, stats, now) }
  })
}

function runNote(step: StepId, settings: Settings, stats: Stats | null, now: Date): string {
  if (step !== 'search') return 'will run'
  if (settings.searchMode === 'fixed') return `${settings.searchCount} searches`
  const needed = searchesNeeded(stats, now)
  return needed == null ? `up to ${settings.searchCount} searches (progress unknown)` : `${needed} searches needed`
}

// The steps the routine should queue, in order. The stats read always runs
// first when enabled, because every later skip verdict depends on it.
export function routineQueue(settings: Settings): StepId[] {
  const enabled = settings.stepOrder.filter((s) => settings.steps[s])
  return enabled.includes('stats') ? ['stats', ...enabled.filter((s) => s !== 'stats')] : enabled
}

// After the run's final read: which enabled steps still look unfinished and
// are worth one more try. A second recovery round only runs if the first one
// made measurable progress (fewer steps unfinished).
export const MAX_RECOVERY_ROUNDS = 2

export function recoverySteps(
  settings: Settings,
  stats: Stats | null,
  round: number,
  previouslyOpen: number | null,
  now: Date = new Date(),
): StepId[] {
  if (round >= MAX_RECOVERY_ROUNDS || !stats) return []
  const open = routineQueue(settings).filter(
    (step) => step !== 'stats' && step !== 'keepEarning' && isProvablyOpen(step, stats, now),
  )
  if (previouslyOpen != null && open.length >= previouslyOpen) return []
  return open
}

// Recovery needs positive evidence that work is left; an unreadable value is
// not evidence (unlike the skip rule, which runs on unknown).
function isProvablyOpen(step: StepId, stats: Stats, now: Date): boolean {
  if (stepSkipReason(step, stats, now)) return false
  switch (step) {
    case 'search':
      return (searchesNeeded(stats, now) ?? 0) > 0
    case 'dailySet':
      return stats.activities.dailySet != null
    case 'imageSearch':
      return stats.activities.visualSearch != null
    case 'claim':
      return (Number(String(stats.readyToClaim ?? '').replace(/[^\d]/g, '')) || 0) > 0
    default:
      return false
  }
}
