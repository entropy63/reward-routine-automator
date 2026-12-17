// Commands from the popup and dashboard to the worker. State flows the other
// way through chrome.storage, so these are the only messages there are.

import type { StepId } from './settings.ts'

export type Command =
  | { type: 'runRoutine' }
  | { type: 'runSteps'; steps: StepId[] }
  | { type: 'stop' }
  | { type: 'refreshStats' }
  | { type: 'clearLog' }
  | { type: 'resetHistory' }

export interface CommandReply {
  ok: boolean
  error?: string
}

export function send(command: Command): Promise<CommandReply> {
  return chrome.runtime.sendMessage(command)
}
