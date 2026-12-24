import { motion } from 'framer-motion'
import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { Settings, StepId } from '../../shared/settings.ts'
import { STEP_LABEL } from '../../shared/settings.ts'
import type { HistoryEntry, RunState, Stats } from '../../shared/storage.ts'
import { sendMessage } from '../../shared/messages.ts'
import { progressPair, statsAreCurrent } from '../../background/pure/verdicts.ts'
import { enabledRoutinePlan } from '../../background/pure/plan.ts'
import { earnedToday, parsePoints, trendPerDay } from '../../background/pure/history.ts'
import { localDayKey } from '../../background/core/day.ts'
import { HistoryChart } from '../../pages/dashboard/HistoryChart.tsx'
import { viewVariants } from '../fx/motion-presets.ts'
import { PointsRing } from '../components/PointsRing.tsx'
import { EstimateCard } from '../components/EstimateCard.tsx'
import { useEstimate } from '../hooks/useEstimate.ts'
import { useRunState } from '../hooks/useRunState.ts'
import { useActivityLog } from '../hooks/useActivityLog.ts'
import { useStreakHistory } from '../hooks/useStats.ts'
import { effectiveGoal } from '../../background/pure/earning-rules.ts'
import { WeeklyStreaks } from '../components/WeeklyStreaks.tsx'
import { PopupWidget } from '../components/PopupWidget.tsx'
import { WidgetChooser } from '../components/WidgetChooser.tsx'
import { RefreshIcon } from '../components/icons.tsx'
import { displayPoints, formatNumber, signed } from '../lib/format.ts'
import { useCountUp } from '../lib/useCountUp.ts'
import { usePopupWidgets } from '../hooks/usePopupWidgets.ts'
import { lonelyCompact, moveWidget, resizeWidget, WIDGETS } from '../lib/widget-layout.ts'
import type { WidgetId, WidgetSize } from '../lib/widget-layout.ts'
import { GaugeArc } from '../today/GaugeArc.tsx'
import { DayBars } from '../today/DayBars.tsx'
import { RunningTile } from '../today/RunningTile.tsx'
import { RunLogTile } from '../today/RunLogTile.tsx'
import { useNow } from '../today/useNow.ts'
import { dayBars, goalGauge, nextRunPeak, runView, streakRows } from '../today/model.ts'
import type { RunPeak } from '../today/model.ts'

export interface TodayProps {
  settings: Settings; stats: Stats | null; history: HistoryEntry[]; motionOn: boolean
  editing: boolean; onEditingChange: (editing: boolean) => void
  /** Refresh stats (the "Updated Xm ago" control on the Points tile). Falls back to sending REFRESH_STATS itself. */
  onRefresh?: () => void
  refreshing?: boolean
  /** Opens the Redeem view (the "Set a goal" action). Hidden when not given. */
  onOpenRedeem?: () => void
  /** Test / preview override; normally read live from storage. */
  runState?: RunState
}

export function Today({ settings, stats, history, motionOn, editing, onEditingChange, onRefresh, refreshing, onOpenRedeem, runState: runStateProp }: TodayProps) {
  const layout = usePopupWidgets(effectiveGoal(settings).target > 0)
  const liveRunState = useRunState()
  const runState = runStateProp ?? liveRunState
  const log = useActivityLog()
  const streakHistory = useStreakHistory()
  const available = parsePoints(stats?.availablePoints)
  const shown = useCountUp(available, motionOn)
  const readPair = progressPair(stats?.searchPoints)
  const fresh = statsAreCurrent(stats)
  // Yesterday's 90/90 says nothing about today.
  const pair = fresh ? readPair : null
  const delta = earnedToday(history, localDayKey())
  const { target: goal, label: goalLabel } = effectiveGoal(settings)
  const perDay = trendPerDay(history)
  const estimate = useEstimate(settings)
  // The source-by-source estimate leads; the plain balance trend is the fallback.
  const plan = enabledRoutinePlan(settings, stats)
  const gauge = goalGauge(available, goal)
  const bars14 = dayBars(history, 14)

  // Live run: the biggest `remaining` seen is the total; search points at the start give "+X this run".
  const peakRef = useRef<RunPeak | null>(null)
  if (runState.batch) peakRef.current = nextRunPeak(peakRef.current, runState.batch, pair ? pair[0] : null)
  const view = runView(runState, peakRef.current, pair ? pair[0] : null, log.lastQuery?.text ?? null)
  const running = view != null && !editing
  const now = useNow(running && !view!.paused && !view!.pausing)
  const [resuming, setResuming] = useState(false)
  const [refreshBusy, setRefreshBusy] = useState(false)
  // The worker answers at once and resumes in the background, so stay "checking" until the pause clears (30 s cap, reset on failure).
  const resume = async () => { setResuming(true); try { const r = await sendMessage({ type: 'RESUME_ACTIVITY' }); if (r && 'ok' in r && r.ok === false) setResuming(false) } catch { setResuming(false) } }
  useEffect(() => { if (!runState.pause) setResuming(false) }, [runState.pause])
  useEffect(() => { if (!resuming) return; const t = setTimeout(() => setResuming(false), 30000); return () => clearTimeout(t) }, [resuming])
  const refresh = onRefresh ?? (async () => { setRefreshBusy(true); try { await sendMessage({ type: 'REFRESH_STATS' }) } finally { setRefreshBusy(false) } })
  const isRefreshing = refreshing ?? refreshBusy

  const toggle = (id: string, visible: boolean) => {
    void layout.save(visible ? [...layout.items, { id: id as WidgetId, size: 'wide' }] : layout.items.filter(widget => widget.id !== id))
  }
  const chooser = <WidgetChooser name="Today widgets" disabled={!layout.writable}
    items={WIDGETS.map(widget => ({ ...widget, visible: layout.items.some(item => item.id === widget.id) }))} onToggle={toggle} />

  const hasBalance = layout.items.some(item => item.id === 'balance')
  const rows = streakRows(settings, stats, streakHistory, localDayKey())

  const refreshButton = <button type="button" className={`fresh${isRefreshing ? ' fresh--busy' : ''}${fresh ? '' : ' fresh--stale'}`} onClick={() => void refresh()} disabled={isRefreshing} title="Refresh stats">
    <RefreshIcon aria-hidden="true" /><span>{isRefreshing ? 'Updating…' : fresh ? 'Updated today' : 'Refresh to update'}</span></button>

  interface Parts { title?: ReactNode; action?: ReactNode; label?: string; body: ReactNode; bare?: boolean }
  function parts(id: WidgetId, size: WidgetSize): Parts {
    const compact = size === 'compact'
    if (id === 'balance') {
      if (running && !editing) return { bare: true, body: <RunningTile view={view!} runState={runState} now={now} onResume={() => void resume()} resuming={resuming} /> }
      return {
        title: 'Available points', action: compact ? undefined : <span className="tile__hint">last 14 days</span>,
        body: <div className={`points${compact ? ' points--compact' : ''}`}>
          <div className="points__main">
            <span className="points__value hero-value">{shown == null ? '—' : formatNumber(shown)}</span>
            <div className="points__meta">{delta != null && <span className={`delta${delta > 0 ? ' delta--up' : delta < 0 ? ' delta--down' : ''}`}>{signed(delta)} today</span>}{refreshButton}</div>
            {size === 'detailed' && <div className="balance-details"><span>Ready to claim<strong>{displayPoints(stats?.readyToClaim, '—')}</strong></span><span>Daily streak<strong>{stats?.dailyStreak || '—'}</strong></span><span>Stamp bonus<strong>{stats?.stampBonus || '—'}</strong></span></div>}
          </div>
          {!compact && <div className="points__bars"><DayBars model={bars14} /></div>}
        </div>,
      }
    }
    if (id === 'search') {
      const left = pair ? Math.max(0, pair[1] - pair[0]) : null
      const text = pair == null ? 'Refresh to read today’s search points.' : left === 0 ? 'All search points earned today.' : `${formatNumber(left!)} points left today`
      return {
        title: 'Search points',
        body: <div className={`search${compact ? ' search--compact' : ''}`}>
          <PointsRing done={pair ? pair[0] : null} total={pair ? pair[1] : null} label="today" size={compact ? 108 : 104} />
          <p className="search__text">{compact ? text : <><strong className="search__big">{pair ? `${pair[0]} / ${pair[1]}` : '—'}</strong><span>{text}</span></>}</p>
        </div>,
      }
    }
    if (id === 'streaks') {
      if (running && !editing) return { bare: true, body: <RunLogTile log={log} compact={compact} /> }
      return { title: 'Streaks', body: <WeeklyStreaks rows={rows} compact={compact} /> }
    }
    if (id === 'history') return {
      body: <>
        <div className="popup-history-chart"><HistoryChart history={history} days={size === 'detailed' ? 90 : compact ? 7 : 30} /></div>
        <div className="history-summary"><span>{size === 'detailed' ? '90' : compact ? '7' : '30'} days</span><strong>{perDay != null ? `~${formatNumber(Math.round(perDay))} pts/day` : 'Building your trend'}</strong></div>
        {size === 'detailed' && <p className="widget-footnote">Each bar shows the recorded change in balance for that day.</p>}
      </>,
    }
    if (id === 'goal') {
      if (!(goal > 0)) return { title: 'Points goal', body: <div className="goal-empty">
        <p className="tile__empty">No goal yet. Pick a gift card to aim for.</p>
        {onOpenRedeem && <button type="button" className="btn btn--sm btn--primary" onClick={onOpenRedeem}>Set a goal</button>}</div> }
      const pct = Math.round(gauge.pct * 100)
      return {
        title: goalLabel ? <>Goal · <span className="tile__titlename" title={goalLabel}>{goalLabel}</span></> : 'Points goal',
        label: goalLabel ? `Goal: ${goalLabel}` : 'Points goal',
        body: <div className={`goalbox${compact ? ' goalbox--compact' : ''}`}>
          <GaugeArc value={gauge.pct}>
            <span className="gauge__pct">{available == null ? '—' : gauge.reached ? '100%' : `${pct}%`}</span>
            <span className="gauge__sub">{available == null ? 'no balance yet' : gauge.reached ? 'goal reached 🎉' : `${formatNumber(gauge.toGo)} to go`}</span>
          </GaugeArc>
          <div className="goalbox__est"><EstimateCard estimate={estimate} details={size === 'detailed'} compact={compact} /></div>
        </div>,
      }
    }
    return { title: 'Next routine', body: <>
      {!settings.startupEnabled && <p className="widget-footnote">Auto-start is off.</p>}
      {!plan.length ? <p className="muted small">No startup steps are enabled.</p> : <ul className="plan">{plan.map(entry => <li key={entry.id} className={`plan-row${entry.willRun ? '' : ' plan-row--skip'}`}>
        <span className={`plan-dot${entry.willRun ? ' run' : ' skip'}`} /><span className="plan-label">{STEP_LABEL[entry.id as StepId] ?? entry.id}</span><span className="plan-note">{entry.willRun ? 'Ready' : entry.reason}</span>
      </li>)}</ul>}
    </> }
  }

  // A live run is always visible: when the Points widget is hidden, its tile rides on top.
  const floatingRun = running && !hasBalance

  return <motion.div className="view today-view" variants={viewVariants} initial="initial" animate="enter" exit="exit">
    {editing && <div className="today-toolbar"><h1>Edit widgets</h1>
      <div className="today-tools"><button type="button" className="btn btn--sm btn--primary" onClick={() => onEditingChange(false)}>Done editing</button>{chooser}</div>
    </div>}
    {layout.error && <div className="widget-layout-error" role="status">{layout.error}<button className="activity-action" onClick={layout.retry}>Retry layout</button></div>}
    {editing && <div className="widget-edit-note"><span>Choose a size. Move or hide any widget.</span><button type="button" className="activity-action" disabled={!layout.writable} onClick={() => void layout.reset()}>Reset layout</button></div>}
    {!layout.loaded && !layout.error ? <p className="muted small" role="status">Loading widgets…</p> : <div className="today-widget-grid">
      {floatingRun && <div className="popup-widget popup-widget--wide" data-widget-id="running"><RunningTile view={view!} runState={runState} now={now} onResume={() => void resume()} resuming={resuming} /></div>}
      {layout.items.map((widget, index) => {
        const p = parts(widget.id, widget.size)
        return <PopupWidget key={widget.id} widget={widget} editing={editing && layout.writable} first={index === 0} last={index === layout.items.length - 1}
          lone={lonelyCompact(layout.items, index)} title={p.title} action={p.action} label={p.label} bare={p.bare}
          resize={size => void layout.save(resizeWidget(layout.items, widget.id, size))}
          move={direction => void layout.save(moveWidget(layout.items, widget.id, direction))}
          remove={() => toggle(widget.id, false)}>{p.body}</PopupWidget>
      })}
    </div>}
    {layout.loaded && layout.items.length === 0 && <div className="widgets-empty"><h2>Make room for what matters</h2><p>{editing ? 'Use Add widgets to start your own view of the day.' : 'Choose Customize widgets in the toolbar to start your own view of the day.'}</p></div>}
  </motion.div>
}
