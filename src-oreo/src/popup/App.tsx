import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence } from 'framer-motion'
import { getSettings, DEFAULT_SETTINGS } from '../shared/settings.ts'
import { sendMessage } from '../shared/messages.ts'
import { slotMissingDefaults } from '../background/pure/orders.ts'
import { useSettings } from './hooks/useSettings.ts'
import { useRunState } from './hooks/useRunState.ts'
import { usePointsHistory, useStats } from './hooks/useStats.ts'
import { useMessage } from './hooks/useMessage.ts'
import { useTheme } from './hooks/useTheme.ts'
import { useMouseEscape } from './hooks/useMouseEscape.ts'
import { useMotionEnabled } from './fx/motion-presets.ts'
import { Background } from './fx/Background.tsx'
import { Banners } from './components/Banners.tsx'
import { NotificationCard } from './components/NotificationCard.tsx'
import { Today } from './views/Today.tsx'
import { Run } from './views/Run.tsx'
import { BrandMark } from './components/BrandMark.tsx'
import { TopBar } from './shell/TopBar.tsx'
import { Dock } from './shell/Dock.tsx'
import { MoreMenu } from './shell/MoreMenu.tsx'
import type { MenuItem } from './shell/MoreMenu.tsx'
import { RunControl } from './shell/RunControl.tsx'
import { ShellContext } from './shell/ShellContext.tsx'
import { chipOf } from './shell/run-ui.ts'
import type { DockTab, DockTabId } from './shell/types.ts'
import { StorageGate } from './components/StorageGate.tsx'
import { ViewBoundary } from './components/ViewBoundary.tsx'
import {
  BackIcon,
  BellIcon,
  CheckCircleIcon,
  FlaskIcon,
  LayoutDashboardIcon,
  PlayIcon,
  RedoIcon,
  RefreshIcon,
  WidgetEditIcon,
} from './components/icons.tsx'

import { RewardsLink } from './components/RewardsLink.tsx'

type Tab = 'today' | 'redeem' | 'activity'
// Views that sit over the tab the person came from: Settings (a dock tab) and
// Run options (reached from the "..." menu or the status chip, no dock tab).
type Overlay = 'settings' | 'runNow' | null
const Settings = lazy(() => import('./views/Settings.tsx').then((module) => ({ default: module.Settings })))
const Redeem = lazy(() => import('./views/Redeem.tsx').then((module) => ({ default: module.Redeem })))
const Activity = lazy(() => import('./views/Activity.tsx').then((module) => ({ default: module.Activity })))

const TAB_LABELS: Record<Tab, string> = { today: 'Today', redeem: 'Redeem', activity: 'Activity' }

export function App() {
  const { settings, save, loaded, error, retry } = useSettings()
  const runState = useRunState()
  const stats = useStats()
  const history = usePointsHistory()
  const { send, busy, error: commandError, clearError } = useMessage()

  useTheme(settings)
  // Low power mode overrides the animations toggle: everything that moves —
  // view transitions, the troll, the backdrop — goes still in one switch.
  const motionOn = useMotionEnabled(settings.animationsEnabled && !settings.lowPowerMode)
  // The troll: everything dodges the cursor while this is on. Same motion gate
  // as the rest of the popup (the animations toggle + OS reduced-motion).
  useMouseEscape(settings.mouseEscapeEnabled && motionOn)

  const [tab, setTab] = useState<Tab>('today')
  const [overlay, setOverlay] = useState<Overlay>(null)
  const [widgetEditing, setWidgetEditing] = useState(false)
  // The Developer Option "preview every banner": local state only — the sample
  // payloads live in the component (src-donut's testNotificationsBtn was DOM-only
  // the same way), so the preview vanishes on the next popup open.
  const [bannerPreview, setBannerPreview] = useState(false)

  // Refresh-on-open: read the setting authoritatively (not the default-merged
  // first render) and fire once. sendMessage/getSettings directly — this is a
  // one-shot, not a subscription.
  const firedRef = useRef(false)
  useEffect(() => {
    if (firedRef.current) return
    firedRef.current = true
    getSettings().then((s) => {
      if (s.refreshStatsOnPopupOpen) sendMessage({ type: 'REFRESH_STATS' })
    }).catch(() => {})
  }, [])

  const chip = chipOf(runState, commandError)
  // One height for every tab (the frame never resizes on tab switches — the
  // stage scrolls); the popupHeight setting (240–600) overrides the 560
  // default, and anything else falls back to it.
  const height = settings.popupHeight >= 240 && settings.popupHeight <= 600 ? settings.popupHeight : 560

  // The dock follows the layout editor: the saved sectionOrder (normalized the
  // same way the routine normalizes its step order), minus the tabs the user
  // hid. 'runNow' is no longer a tab: the old value is ignored (kept in saved
  // settings for backup compatibility). If today's own tab is ever hidden or
  // the current tab goes away, fall back to the first visible one so the stage
  // is never empty. Settings is always the last dock slot.
  const wantedTabs = slotMissingDefaults(settings.sectionOrder, DEFAULT_SETTINGS.sectionOrder).filter(
    (id) => id in TAB_LABELS && !settings.hiddenSections.includes(id),
  ) as Tab[]
  // Everything hidden (possible in older settings): keep Today, the way out.
  const visibleTabs: Tab[] = wantedTabs.length ? wantedTabs : ['today']
  // The menu can open the board editor even when Today is hidden from the
  // navigation. Closing the editor restores the saved tab visibility.
  const activeTab: Tab = widgetEditing && !overlay ? 'today' : visibleTabs.includes(tab) ? tab : visibleTabs[0] || 'today'
  const dockTabs: DockTab[] = [...visibleTabs.map((id) => ({ id, label: TAB_LABELS[id] })), { id: 'settings', label: 'Settings' }]
  const dockActive: DockTabId | null = overlay === 'settings' ? 'settings' : overlay === 'runNow' ? null : activeTab

  const shell = useMemo(() => ({
    refreshStats: () => { void send({ type: 'REFRESH_STATS' }) },
    refreshing: busy === 'REFRESH_STATS',
    openRunOptions: () => { setWidgetEditing(false); setOverlay('runNow') },
  }), [send, busy])

  // Withhold the UI until the stored settings arrive: rendering from the
  // defaults first meant a visible flash when they differ (the glass tint's
  // alpha now tracks the blur knob, so a default-blur frame looked
  // near-transparent before the user's blur loaded — plus theme/appearance/
  // frame-height jumps). storage.sync answers in tens of ms warm.
  if (!loaded) return <StorageGate error={error} retry={retry} />

  const toggleEditing = () => {
    setOverlay(null)
    setTab('today')
    setWidgetEditing(activeTab !== 'today' || overlay !== null || !widgetEditing)
  }
  const menu: MenuItem[] = [
    { id: 'run-options', label: 'Run options', onSelect: shell.openRunOptions, icon: <PlayIcon aria-hidden="true" /> },
    { id: 'customize', label: 'Customize widgets', onSelect: toggleEditing, pressed: widgetEditing, icon: <WidgetEditIcon aria-hidden="true" /> },
    { id: 'refresh', label: 'Refresh stats', onSelect: shell.refreshStats, icon: <RefreshIcon aria-hidden="true" /> },
    // Developer Options (gated on the Settings toggle, like the other builds):
    // the finish-screen opener — the dashboard overlay the routine itself opens
    // at endRoutine — the once-per-day reset, so the next browser start runs
    // the startup routine again, the Rewards-API probe, which fetches the JSON
    // endpoint the dashboard itself loads and logs its shape to the worker
    // console, and the banner preview, which raises every banner the extension
    // can show with sample payloads. The launches themselves walk their own gates.
    ...(settings.developerOptionsEnabled ? [
      { id: 'dev-done', group: 'Developer tools', label: 'Open the finish screen', onSelect: () => send({ type: 'OPEN_ROUTINE_DONE' }), icon: <CheckCircleIcon aria-hidden="true" /> },
      { id: 'dev-reset', group: 'Developer tools', label: 'Run the routine again on the next browser start', onSelect: () => send({ type: 'RESET_ROUTINE_DAY' }), icon: <RedoIcon aria-hidden="true" /> },
      { id: 'dev-probe', group: 'Developer tools', label: 'Probe the Rewards API', onSelect: () => send({ type: 'PROBE_REWARDS_API' }), icon: <FlaskIcon aria-hidden="true" /> },
      { id: 'dev-banners', group: 'Developer tools', label: 'Preview every banner', onSelect: () => setBannerPreview((v) => !v), pressed: bannerPreview, icon: <BellIcon aria-hidden="true" /> },
    ] satisfies MenuItem[] : []),
  ]
  const title = overlay === 'runNow' ? 'Run options' : 'Oreo'

  return (
    <div className="app" style={{ height }} data-low-power={settings.lowPowerMode || undefined} data-motion={motionOn ? 'on' : undefined}
      data-top-bar-background={settings.topBarBackground} data-bottom-bar-background={settings.bottomBarBackground}
      data-widget-editing={widgetEditing}>
      <Background style={settings.background} animate={motionOn} />

      <TopBar
        title={title}
        chip={chip}
        onChip={shell.openRunOptions}
        lead={overlay === 'runNow' ? (
          /* Run options has no dock tab of its own, so Back is its way out
           * (data-no-escape keeps it clickable while the troll is on). Settings
           * is left through the dock tabs, which are also data-no-escape. */
          <button className="icon-btn" onClick={() => setOverlay(null)} aria-label="Back" title="Back" data-no-escape>
            <BackIcon />
          </button>
        ) : (
          <BrandMark className="brand-glyph" />
        )}
        actions={<>
          {/* The full-screen dashboard (user request, 2026-09-08): always
           * visible, not dev-gated — it is the extension's analytics surface,
           * the same data the popup shows, at full size. The worker opens it
           * in a foreground tab (OPEN_DASHBOARD). */}
          <RewardsLink label short />
          <button className="icon-btn" onClick={() => send({ type: 'OPEN_DASHBOARD' })} aria-label="Open the dashboard" title="Open the full-screen dashboard">
            <LayoutDashboardIcon />
          </button>
          <MoreMenu items={menu} />
        </>}
      />

      <ShellContext.Provider value={shell}>
      <main className="stage" tabIndex={0} aria-label="Extension content">
        {commandError && <NotificationCard className="action-feedback" urgent onDismiss={clearError} dismissLabel="Dismiss action message">{commandError}</NotificationCard>}
        {/* Compact notices stay independent of the view's width and state. */}
        {overlay !== 'settings' && <Banners stats={stats} preview={bannerPreview} />}
        <ViewBoundary><Suspense fallback={<div className="view-loading" role="status">Opening view…</div>}>
        <AnimatePresence mode="wait">
          {overlay === 'settings' ? (
            <Settings key="settings" settings={settings} save={save} motionOn={motionOn} />
          ) : overlay === 'runNow' ? (
            <Run key="run" settings={settings} save={save} runState={runState} send={send} busy={busy} motionOn={motionOn} />
          ) : activeTab === 'today' ? (
            <Today key="today" settings={settings} stats={stats} history={history} motionOn={motionOn}
              editing={widgetEditing} onEditingChange={setWidgetEditing}
              onRefresh={shell.refreshStats} refreshing={shell.refreshing}
              onOpenRedeem={visibleTabs.includes('redeem') ? () => { setWidgetEditing(false); setOverlay(null); setTab('redeem') } : undefined} />
          ) : activeTab === 'redeem' ? (
            <Redeem key="redeem" stats={stats} send={send} busy={busy} motionOn={motionOn} />
          ) : (
            <Activity key="activity" runState={runState} />
          )}
        </AnimatePresence>
        </Suspense></ViewBoundary>
      </main>
      </ShellContext.Provider>

      <Dock
        tabs={dockTabs}
        active={dockActive}
        centre={<RunControl runState={runState} send={send} />}
        onSelect={(id) => {
          setWidgetEditing(false)
          if (id === 'settings') return setOverlay('settings')
          setOverlay(null)
          setTab(id)
        }}
      />
    </div>
  )
}
