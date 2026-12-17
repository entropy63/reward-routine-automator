// The run context every step receives, and the two helpers every step uses
// to honor Stop: checkpoint() between actions and pause() for waits.

import type { Settings } from '../shared/settings.ts'
import type { Job, StepStatus } from '../shared/storage.ts'
import { sleep } from './workspace.ts'

export interface StepContext {
  job: Job
  settings: Settings
  signal: AbortSignal
  status(text: string): Promise<void>
  save(): Promise<void>
  // Tells the runner's watchdog the step is still making its way.
  alive?(): void
}

export interface StepOutcome {
  status: StepStatus
  note: string
}

export class Stopped extends Error {}

export function checkpoint(ctx: StepContext): void {
  ctx.alive?.()
  if (ctx.signal.aborted) throw new Stopped('stopped')
}

// Sleep that wakes early on Stop.
export async function pause(ctx: StepContext, ms: number): Promise<void> {
  const until = Date.now() + ms
  while (Date.now() < until) {
    checkpoint(ctx)
    await sleep(Math.min(1000, until - Date.now()))
  }
  checkpoint(ctx)
}
