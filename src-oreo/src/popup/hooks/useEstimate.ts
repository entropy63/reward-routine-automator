import { useMemo } from 'react'
import type { Settings } from '../../shared/settings.ts'
import { estimateFromState } from '../../background/pure/estimate.ts'
import type { Estimate } from '../../background/pure/estimate.ts'
import { localDayKey } from '../../background/core/day.ts'
import { usePointsHistory, useStats, useStreakHistory } from './useStats.ts'

// The goal estimate for the popup and the dashboard: same inputs, same pure
// function, so the two places can never show different numbers.
export function useEstimate(settings: Settings): Estimate {
  const stats = useStats()
  const history = usePointsHistory()
  const streakHistory = useStreakHistory()
  const today = localDayKey()
  return useMemo(
    () => estimateFromState({ settings, stats, history, streakHistory, today }),
    [settings, stats, history, streakHistory, today],
  )
}
