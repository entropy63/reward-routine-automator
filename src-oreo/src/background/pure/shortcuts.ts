// Keyboard shortcuts (6.12.0). The manifest always registers the two commands
// (Chrome has no way to register them conditionally), so the worker decides
// whether a press does anything: only when the user turned the Settings
// toggle on. Returns the same message type the popup's Run / Stop buttons
// send, or null for "ignore this press".

export type ShortcutMessage = 'RUN_FULL_ROUTINE' | 'STOP_BATCH' | 'PAUSE_ACTIVITY' | 'RESUME_ACTIVITY'

// Just the run-state fields the pause shortcut reads (a subset of RunState).
export interface ShortcutRunState {
  batch?: unknown
  routine?: unknown
  pause?: unknown
}

export function shouldHandleCommand(command: string, settings: { shortcutsEnabled: boolean }, runState?: ShortcutRunState): ShortcutMessage | null {
  if (!settings.shortcutsEnabled) return null
  if (command === 'run-routine') return 'RUN_FULL_ROUTINE'
  if (command === 'stop-routine') return 'STOP_BATCH'
  // Alt+Shift+P (Oreo 8.0.0): a toggle. Only a batch or a routine can pause.
  if (command === 'pause-routine') {
    if (!runState || !(runState.batch || runState.routine)) return null
    return runState.pause ? 'RESUME_ACTIVITY' : 'PAUSE_ACTIVITY'
  }
  return null
}
