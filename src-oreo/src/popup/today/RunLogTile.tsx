import type { CSSProperties } from 'react'
import { TodayTile } from './TodayTile.tsx'
import type { ActivityLog } from '../hooks/useActivityLog.ts'

// "Run log": the streaks tile while a run is live. Newest first: the last
// query typed, then the latest line from each engine area (existing activity
// log; there is no per-search history to show). OK/failed is a glyph + word,
// never colour alone.
export function runLogRows(log: ActivityLog, max = 4): { key: string; kind: string; text: string; ok: boolean | null }[] {
  const rows: { key: string; kind: string; text: string; ok: boolean | null }[] = []
  if (log.lastQuery?.text) rows.push({ key: 'q', kind: 'Search', text: `“${log.lastQuery.text}”`, ok: true })
  for (const [key, kind, row] of [['t', 'Tabs', log.tabAction], ['r', 'Rewards', log.rewards], ['i', 'Image', log.imageLog], ['s', 'Stats', log.statsLog]] as const) {
    if (row?.detail) rows.push({ key, kind, text: row.detail, ok: row.ok })
  }
  return rows.slice(0, max)
}

export function RunLogTile({ log, compact }: { log: ActivityLog; compact?: boolean }) {
  const rows = runLogRows(log, compact ? 3 : 4)
  return (
    <TodayTile title="Run log" size={compact ? 'half' : 'wide'} className="tile--log">
      {rows.length === 0 ? <p className="tile__empty">Nothing logged yet. New lines show up here.</p> : (
        <ol className="runlog">
          {rows.map((r, i) => <li key={r.key} className="runlog__row" style={{ '--i': i, opacity: 1 - i * 0.18 } as CSSProperties}>
            <span className="runlog__kind">{r.kind}</span>
            <span className="runlog__text" title={r.text}>{r.text}</span>
            <span className={`runlog__ok${r.ok === false ? ' runlog__ok--bad' : ''}`} aria-label={r.ok === false ? 'failed' : r.ok ? 'ok' : 'info'}>{r.ok === false ? '✕' : r.ok ? '✓' : '·'}</span>
          </li>)}
        </ol>
      )}
    </TodayTile>
  )
}
