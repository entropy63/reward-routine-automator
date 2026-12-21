import { useCallback, useEffect, useId, useRef, useState } from 'react'
import type { Message, MessageResponse } from '../../shared/messages.ts'
import type { RunState } from '../../shared/storage.ts'
import { loadPeak, savePeak } from '../lib/run-peak.ts'
import { PausePopover } from './PausePopover.tsx'
import { RunButton } from './RunButton.tsx'
import {
  LONG_PRESS_MS, TOUCH_AUTOCLOSE_MS, mainClickFor, popoverDelay, popoverFor, popoverVisible, runModeOf, runProgress,
} from './run-ui.ts'

// The centre of the dock: Run/Stop button + pause popover. Click rules:
//  - idle: click = run the routine.
//  - running, mouse or keyboard: click = Stop; the popover offers Pause.
//  - paused: the amber Play button = Resume; the popover offers Stop run.
//  - touch while running: a tap opens the popover ([Pause] + [Stop run]) so Stop
//    is never one accidental tap; a long-press (450ms) opens it too.
// Popover opens after 150ms of hover (0 for keyboard focus and touch) and
// closes 250ms after the pointer leaves the wrapper, which includes a bridge
// zone, so moving up to the Pause button never closes it. Esc closes it.
interface Props {
  runState: RunState
  send: (message: Message) => Promise<MessageResponse>
}

// The batch only stores how many are left; remember the biggest number seen
// during this run so the ring can show progress.
function useMaxRemaining(runState: RunState): number {
  const seen = useRef({ runId: -1, max: 0 })
  const batch = runState.batch
  if (!batch) {
    if (!runState.routine) seen.current = { runId: -1, max: 0 }
  } else {
    if (seen.current.runId !== batch.runId) seen.current = { runId: batch.runId, max: loadPeak(batch.runId)?.peak ?? 0 }
    const before = seen.current.max
    seen.current.max = Math.max(before, batch.remaining)
    if (seen.current.max !== before || before === 0) savePeak({ runId: batch.runId, peak: seen.current.max, startDone: loadPeak(batch.runId)?.startDone ?? null })
  }
  return seen.current.max
}

export function RunControl({ runState, send }: Props) {
  const popId = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pointer = useRef<'mouse' | 'touch' | 'pen' | 'key'>('key')
  const longPress = useRef<{ timer?: ReturnType<typeof setTimeout>; fired: boolean }>({ fired: false })

  const [resuming, setResuming] = useState(false)
  const [hover, setHover] = useState(false)
  const [focus, setFocus] = useState(false)
  const [touch, setTouch] = useState(false)
  const [dismissed, setDismissed] = useState(false)
  const [shown, setShown] = useState(false)
  const [announce, setAnnounce] = useState('')

  const mode = runModeOf(runState, resuming)
  const view = popoverFor(runState, mode, touch)
  const available = view !== null
  const inputs = { hover, focus, touch, dismissed }
  const wanted = popoverVisible(inputs, available)
  const maxRemaining = useMaxRemaining(runState)
  const progress = runProgress(runState, maxRemaining)
  const left = runState.batch ? runState.batch.remaining : runState.routine ? runState.routine.pendingSteps.length : undefined

  // Resuming ends when the worker clears the pause (or after 30s, in case the
  // progress check failed and the run stayed paused).
  useEffect(() => { if (!runState.pause) setResuming(false) }, [runState.pause])
  useEffect(() => {
    if (!resuming) return
    const timer = setTimeout(() => setResuming(false), 30_000)
    return () => clearTimeout(timer)
  }, [resuming])

  // Hover/focus timing (pure rules in run-ui.ts).
  useEffect(() => {
    if (wanted === shown) return
    const timer = setTimeout(() => setShown(wanted), popoverDelay(shown, wanted, { hover, focus, touch, dismissed }))
    return () => clearTimeout(timer)
  }, [wanted, shown, hover, focus, touch, dismissed])
  useEffect(() => { if (!hover && !focus) setDismissed(false) }, [hover, focus])
  useEffect(() => { if (!available) { setTouch(false); setShown(false); setHover(false) } }, [available])

  // Touch: auto-close after 4s, and a tap outside closes it.
  useEffect(() => {
    if (!touch) return
    const timer = setTimeout(() => setTouch(false), TOUCH_AUTOCLOSE_MS)
    const onDown = (event: PointerEvent) => { if (!wrap.current?.contains(event.target as Node)) setTouch(false) }
    document.addEventListener('pointerdown', onDown)
    return () => { clearTimeout(timer); document.removeEventListener('pointerdown', onDown) }
  }, [touch, mode])

  // Screen readers hear state changes, not the pop-up opening.
  const lastMode = useRef(mode)
  useEffect(() => {
    const before = lastMode.current
    lastMode.current = mode
    if (before === mode) return
    if (mode === 'pausing') setAnnounce('Pausing after the current action')
    else if (mode === 'paused') setAnnounce('Paused')
    else if (mode === 'running' && (before === 'paused' || before === 'pausing' || before === 'resuming')) setAnnounce('Resumed')
    else if (mode === 'idle') setAnnounce('')
  }, [mode])

  const run = useCallback(() => { void send({ type: 'RUN_FULL_ROUTINE' }) }, [send])
  const stop = useCallback(() => { setTouch(false); void send({ type: 'STOP_BATCH' }) }, [send])

  function onMain() {
    if (!view) return
    if (view.state === 'running') void send({ type: 'PAUSE_ACTIVITY' })
    else if (view.state === 'pausing') void send({ type: 'RESUME_ACTIVITY' }) // cancels the request
    else if (view.state === 'paused') stop()
  }

  function resume() {
    setResuming(true)
    void send({ type: 'RESUME_ACTIVITY' }).then((r) => { if (!r.ok) setResuming(false) }, () => setResuming(false))
  }

  function onClick() {
    if (longPress.current.fired) { longPress.current.fired = false; return }
    const action = mainClickFor(mode)
    if (action === 'run') return run()
    if (action === 'resume') return resume()
    if (action === 'none') return
    if ((pointer.current === 'touch' || pointer.current === 'pen') && available) { setTouch((v) => !v); return }
    stop()
  }

  return (
    <div
      ref={wrap}
      className="run-wrap"
      onPointerEnter={(event) => { if (event.pointerType !== 'touch') { setDismissed(false); setHover(true) } }}
      onPointerLeave={(event) => { if (event.pointerType !== 'touch') setHover(false) }}
      onFocus={(event) => { if ((event.target as HTMLElement).matches(':focus-visible')) setFocus(true) }}
      onBlur={(event) => { if (!wrap.current?.contains(event.relatedTarget as Node | null)) setFocus(false) }}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && (shown || wanted)) {
          event.preventDefault()
          event.stopPropagation()
          setDismissed(true)
          setTouch(false)
          setShown(false)
          button.current?.focus()
        }
      }}
    >
      <RunButton
        ref={button}
        mode={mode}
        progress={progress}
        left={left}
        aria-expanded={available ? shown && wanted : undefined}
        aria-controls={available ? popId : undefined}
        onPointerDown={(event) => {
          pointer.current = event.pointerType === 'touch' || event.pointerType === 'pen' ? event.pointerType : 'mouse'
          longPress.current.fired = false
          clearTimeout(longPress.current.timer)
          if (event.pointerType === 'touch' && available) {
            longPress.current.timer = setTimeout(() => { longPress.current.fired = true; setTouch(true) }, LONG_PRESS_MS)
          }
        }}
        onPointerUp={() => clearTimeout(longPress.current.timer)}
        onPointerCancel={() => clearTimeout(longPress.current.timer)}
        onKeyDown={() => { pointer.current = 'key' }}
        onClick={onClick}
      />
      {/* After the button in the DOM so Tab goes Run/Stop -> Pause; it is placed above it with CSS. */}
      {view && <PausePopover id={popId} view={view} open={shown && wanted} onMain={onMain} onStop={stop} />}
      <span className="visually-hidden" role="status" aria-live="polite">{announce}</span>
    </div>
  )
}
