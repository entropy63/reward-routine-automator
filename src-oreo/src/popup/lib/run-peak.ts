// The batch only stores how many searches are LEFT, so the popup learns the run's
// total from the biggest `remaining` it has seen. Keeping that in localStorage
// (per runId) means closing and reopening the popup mid-run does not reset the
// ring / progress strip. A popup first opened mid-run still starts from what is left.
export interface StoredPeak { runId: number; peak: number; startDone: number | null }
const KEY = 'oreo.runPeak'

export function loadPeak(runId: number): StoredPeak | null {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as StoredPeak | null
    return raw && raw.runId === runId && Number.isFinite(raw.peak) ? raw : null
  } catch { return null }
}

export function savePeak(value: StoredPeak): void {
  try { localStorage.setItem(KEY, JSON.stringify(value)) } catch { /* storage unavailable: in-memory only */ }
}
