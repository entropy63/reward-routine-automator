// The Today's streaks tile (Oreo): one clean row per streak — name, "Day N/7",
// seven cells (filled = days done, outlined = today still to do), and the next
// reward. A streak with no card read (Edge / Bing app are off by default on the
// site, or the stats were never read) is dimmed and says so — never a row of
// placeholder dashes. Owns its stats hook. The day-7 reward is a constant read
// off the card; nothing here is guessed when the card is missing.

import type { CSSProperties } from 'react'
import { STREAKS } from '../../../shared/settings.ts'
import type { StreakKey } from '../../../background/pure/earning-rules.ts'
import { STREAK_LENGTH } from '../../../background/pure/earning-rules.ts'
import { parseStreak } from '../../../background/pure/streaks.ts'
import { useStats } from '../../../popup/hooks/useStats.ts'
import { Tile } from './Tile.tsx'
import type { TileProps } from './Tile.tsx'

// The popup's activity keys -> the estimate's streak-card keys.
const CARD_KEY: Record<string, StreakKey> = { bingSearch: 'search', dailySet: 'dailySet', bingApp: 'bingApp', visualSearch: 'visual' }

export function StreaksTile({ seat, ...rest }: TileProps) {
  const stats = useStats()
  const compact = seat.h === 1
  return (
    <Tile id="streaks" title="Today's streaks" seat={seat} className={compact ? 'dash-streaks--compact' : undefined} {...rest}>
      <ul className="dash-streaks">
        {STREAKS.map(({ key, label }) => {
          const card = stats?.streakCards?.[CARD_KEY[key]] ?? null
          const info = parseStreak(stats?.activities?.[key])
          const of = card?.of ?? info?.of ?? STREAK_LENGTH
          const day = card?.day ?? info?.day ?? null
          const todayDone = info?.done != null && info.total != null ? info.done >= info.total : null
          const active = day != null
          const detail = !active
            ? 'Not active'
            : card
              ? `+${card.next} pts next · +${card.final} on day ${of}`
              : todayDone ? 'Today done' : 'Today to do'
          return (
            <li key={key} className="dash-streak" data-active={active || undefined}>
              <div className="dash-streak__head">
                <span className="dash-streak__name">{label}</span>
                <span className="dash-streak__day">{active ? `Day ${day}/${of}` : '—'}</span>
              </div>
              <div className="dash-streak__cells" role="img" aria-label={active ? `${label}: ${day} of ${of} days done${todayDone === false ? ', today still to do' : ''}` : `${label}: not active`}>
                {Array.from({ length: of }, (_, i) => (
                  <span key={i} className="dash-streak__cell" data-state={!active ? 'off' : i < day! ? 'done' : i === day! && todayDone === false ? 'today' : 'todo'} style={{ '--i': i } as CSSProperties} />
                ))}
              </div>
              {!compact && <span className="dash-streak__next">{detail}</span>}
            </li>
          )
        })}
      </ul>
    </Tile>
  )
}
