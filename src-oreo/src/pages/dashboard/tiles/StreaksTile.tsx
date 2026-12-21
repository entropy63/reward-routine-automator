// The dashboard's streaks tile. It reuses the popup's WeeklyStreaks rows (same
// look, same "not kept up" dimming) so the two surfaces never drift apart.
import { localDayKey } from '../../../background/core/day.ts'
import { streakRows } from '../../../popup/today/model.ts'
import { WeeklyStreaks } from '../../../popup/components/WeeklyStreaks.tsx'
import { useStats, useStreakHistory } from '../../../popup/hooks/useStats.ts'
import { useDash } from '../ctx.tsx'
import { Tile } from './Tile.tsx'
import type { TileProps } from './Tile.tsx'

export function StreaksTile({ seat, ...rest }: TileProps) {
  const stats = useStats()
  const history = useStreakHistory()
  const { settings } = useDash()
  const compact = seat.h === 1
  const rows = streakRows(settings, stats, history, localDayKey())
  return (
    <Tile id="streaks" title="Today's streaks" seat={seat} {...rest}>
      <WeeklyStreaks rows={rows} compact={compact} />
    </Tile>
  )
}
