// Keyboard shortcuts (6.12.0). The manifest always registers the two commands
// (Chrome has no way to register them conditionally), so the worker decides
// whether a press does anything: only when the user turned the Settings
// toggle on. Returns the same message type the popup's Run / Stop buttons
// send, or null for "ignore this press".

export type ShortcutMessage = 'RUN_FULL_ROUTINE' | 'STOP_BATCH'

export function shouldHandleCommand(command: string, settings: { shortcutsEnabled: boolean }): ShortcutMessage | null {
  if (!settings.shortcutsEnabled) return null
  if (command === 'run-routine') return 'RUN_FULL_ROUTINE'
  if (command === 'stop-routine') return 'STOP_BATCH'
  return null
}
