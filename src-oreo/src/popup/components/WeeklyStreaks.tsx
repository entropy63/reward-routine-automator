import type { CSSProperties } from 'react'
import type { Stats } from '../../shared/storage.ts'
import { plainStreakRows } from '../today/model.ts'
import type { StreakRow } from '../today/model.ts'

const STATUS = { completed: 'Completed', pending: 'Needs completion', future: 'Upcoming', unknown: 'Not verified' } as const

// Compact per-streak rows: label, seven segments, one short status word on the
// right. A streak that is off or not being kept up (no card read, or its day has
// not moved in two days) is dimmed and says so in words, so colour is never the
// only signal. Rows come from today/model.streakRows (pure, tested).
// `stats` alone (the dashboard tile) draws every row as active.
export function WeeklyStreaks({ rows, stats, compact = false }: { rows?: StreakRow[]; stats?: Stats | null; compact?: boolean }) {
  const list = rows ?? plainStreakRows(stats ?? null)
  return <div className={`weekly-streaks${compact ? ' weekly-streaks--compact' : ''}`}>
    {list.map(({ key, label, days, active, note, reason }) => (
      <div className={`streak-week-row${active ? '' : ' streak-week-row--idle'}`} key={key} title={reason || undefined}>
        <span className="streak-week-name">{label}</span>
        <div className="streak-week" role="list" aria-label={`${label}: seven days${active ? '' : ', not counted'}`}>
          {days.map((day, index) => <span key={day.label} role="listitem" style={{ '--i': index } as CSSProperties} className={`streak-week-segment${day.current ? ' streak-week-segment--current' : ''}`}
            data-state={day.state} aria-current={day.current ? 'date' : undefined} aria-label={`${day.label}: ${STATUS[day.state]}`} title={`${day.label}: ${STATUS[day.state]}`}>
            <span className="streak-week-mark" aria-hidden="true">{day.state === 'pending' ? '•' : ''}</span>
          </span>)}
        </div>
        <span className={`streak-week-val${active ? '' : ' streak-week-val--idle'}`}>{note}</span>
      </div>
    ))}
  </div>
}
