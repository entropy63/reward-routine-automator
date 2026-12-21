import type { Estimate } from '../../background/pure/estimate.ts'
import { formatNumber } from '../lib/format.ts'

// The goal forecast: days + runs, a low–high range, and (on request) the
// source-by-source breakdown with a read / learned / guessed tag on each row.
// Oreo: `compact` is the half-tile read (days, runs, likely range only).
const TAG_TEXT = { read: 'read', learned: 'learned', guessed: 'guessed', off: 'not counted' } as const

function whenText(date: string | null): string {
  if (!date) return ''
  const [y, m, d] = date.split('-').map(Number)
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

export function EstimateCard({ estimate, details = true, compact = false }: { estimate: Estimate; details?: boolean; compact?: boolean }) {
  if (estimate.status === 'no-goal') return null
  if (estimate.status === 'reached') return <p className="est-line">Goal reached 🎉</p>
  if (estimate.status === 'no-data' || estimate.days == null) {
    return <p className="est-line est-line--dim">{compact ? 'No estimate yet.' : 'No estimate yet. Refresh stats, or let a few days build a pace.'}</p>
  }
  const range = estimate.low != null && estimate.high != null && (estimate.low !== estimate.days || estimate.high !== estimate.days)
    ? `${estimate.low}–${estimate.high} days` : null
  return (
    <div className="est">
      <div className="est-head">
        <strong className="est-days">~{formatNumber(estimate.days)} day{estimate.days === 1 ? '' : 's'}</strong>
        <span className="est-runs">{formatNumber(estimate.runs ?? 0)} run{estimate.runs === 1 ? '' : 's'}</span>
        {estimate.rough && <span className="est-tag est-tag--guessed" title="Fewer than 5 days of history">rough</span>}
      </div>
      {compact ? <p className="est-sub">{range ? `likely ${range}` : `around ${whenText(estimate.date)}`}</p> : <p className="est-sub">
        around {whenText(estimate.date)}
        {range ? ` · likely ${range}` : ''}
        {estimate.perDay != null ? ` · ~${formatNumber(Math.round(estimate.perDay))} pts/day` : ''}
      </p>}
      {!compact && estimate.warnings.map((w) => <p key={w} className="est-warn">{w}</p>)}
      {!compact && details && estimate.breakdown.length > 0 && (
        <details className="est-more">
          <summary>How it adds up</summary>
          <ul className="est-rows">
            {estimate.breakdown.map((row) => (
              <li key={row.id} className={`est-row${row.tag === 'off' ? ' est-row--off' : ''}`}>
                <span className="est-row-label">{row.label}{row.note ? <small>{row.note}</small> : null}</span>
                <span className="est-row-pts">{row.tag === 'off' ? '—' : `${formatNumber(Math.round(row.pts))}`}</span>
                <span className={`est-tag est-tag--${row.tag}`}>{TAG_TEXT[row.tag]}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  )
}
