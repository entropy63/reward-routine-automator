// "Searching now" tile 1 while a run is live (WP3): N / total, +X pts this run,
// progress strip, next-search countdown (batch.nextRunAt), current query; for a
// routine it shows the step list instead. Skeleton: props contract only.
export interface RunningTileProps {
  done: number
  total: number
  pointsThisRun?: number
  nextRunAt?: number
  query?: string
}

export function RunningTile({ done, total, pointsThisRun, query }: RunningTileProps) {
  return (
    <section className="tile tile--wide tile--running" aria-live="polite">
      <h2 className="tile__title">Searching now</h2>
      <p className="tile__big">{done} / {total}</p>
      {pointsThisRun != null && <p className="tile__sub">+{pointsThisRun} pts this run</p>}
      {query && <p className="tile__sub">{query}</p>}
    </section>
  )
}
