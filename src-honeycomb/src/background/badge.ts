// The toolbar badge: while a run works it shows the searches still to go
// (or a dot for the other steps), so progress is visible without opening the
// popup. It is cleared when the run ends.

import type { Job } from '../shared/storage.ts'

let last = ''

export function badgeText(job: Job | null): string {
  if (!job) return ''
  if (job.current === 'search' && job.search && job.search.remaining > 0) return String(job.search.remaining)
  return '•'
}

export function showBadge(job: Job | null): void {
  const text = badgeText(job)
  if (text === last) return
  last = text
  void chrome.action.setBadgeText({ text }).catch(() => {})
  if (text) {
    void chrome.action.setBadgeBackgroundColor({ color: '#f2a20c' }).catch(() => {})
    void chrome.action.setBadgeTextColor?.({ color: '#22170a' })?.catch?.(() => {})
  }
}
