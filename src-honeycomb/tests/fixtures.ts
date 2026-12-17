import type { Stats } from '../src/shared/storage.ts'

const NOW = new Date(2026, 11, 17, 12, 0)
// A typical mid-day read, one minute before NOW.
export function stats(patch: Partial<Stats> = {}): Stats {
  return {
    at: NOW.getTime() - 60_000,
    availablePoints: '4,509', readyToClaim: '0', dailyStreak: '6 days', stampBonus: null, membership: 'Gold Member',
    searchPoints: '40/60',
    activities: { bingSearch: 'Day 4 of 7 · 1/1', dailySet: 'Day 2 of 7 · 3/3', bingApp: '0/1', visualSearch: '0/1' },
    keepEarning: { open: 2, total: 5 },
    ...patch,
  }
}

