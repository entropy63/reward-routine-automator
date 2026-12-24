import { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import type { Message, MessageResponse } from '../../shared/messages.ts'
import type { Stats } from '../../shared/storage.ts'
import { parsePoints } from '../../background/pure/history.ts'
import { affordVerdict, detailFresh, searchItems } from '../../background/pure/redeem-catalog.ts'
import type { CatalogItem, SkuValue } from '../../background/pure/redeem-catalog.ts'
import { useRedeemCatalog } from '../hooks/useRedeem.ts'
import { useSettings } from '../hooks/useSettings.ts'
import { formatNumber } from '../lib/format.ts'
import { ActionButton } from './ActionButton.tsx'
import { EmptyState, Skeleton } from './EmptyState.tsx'

// The redeem browser: search the whole catalog, tap an item, see its values
// with cost, stock and "can afford / needs N more". Each value has "Set as
// goal" and "Redeem". Redeem asks the extension's own "Spend X pts on Y?"
// first; only after that does the worker open the page and press "Redeem now"
// (never anything past it — Bing's final confirm is the user's). The button
// is disabled when the value is sold out or the balance is short.
//
// Shared by the popup's Redeem view and the dashboard's catalog tile.

const CATEGORY_LABEL: Record<string, string> = { featured: 'Featured', shop: 'Gift card', donate: 'Donate', win: 'Sweepstakes' }

type Confirm =
  | { kind: 'redeem'; value: Row }
  | { kind: 'goal'; value: Row }
  | null

interface Row {
  label: string
  points: number | null
  available: boolean
  href: string
}

export function RedeemBrowser({
  stats,
  send,
  busy,
}: {
  stats: Stats | null
  send: (message: Message) => Promise<MessageResponse>
  busy: Message['type'] | null
}) {
  const catalog = useRedeemCatalog()
  const { settings } = useSettings()
  const balance = parsePoints(stats?.availablePoints)
  const items = catalog?.items || []

  const [query, setQuery] = useState('')
  const [openHref, setOpenHref] = useState<string | null>(null)
  // The item being read, so one item's read never blocks or labels another's.
  const [readingHref, setReadingHref] = useState<string | null>(null)
  const openRef = useRef<string | null>(null)
  openRef.current = openHref
  const reading = openHref != null && readingHref === openHref
  const [confirm, setConfirm] = useState<Confirm>(null)
  // The note under the browser; `error` comes from the reply's `ok: false`,
  // never from the wording.
  const [noteState, setNoteState] = useState<{ text: string; error: boolean }>({ text: '', error: false })
  const note = noteState.text
  const setNote = (text: string, error = false) => setNoteState({ text, error })

  const open: CatalogItem | null = items.find((i) => i.href === openHref) || null
  const detail = open ? catalog?.details[open.sku || open.href] : undefined
  const shown = useMemo(() => searchItems(items, query), [items, query])

  const readValues = (item: CatalogItem, refresh: boolean) => {
    setReadingHref(item.href)
    setNote(refresh ? 'Reading the values again…' : '')
    send({ type: 'READ_REDEEM_ITEM', href: item.href, refresh }).then((r) => {
      setReadingHref((now) => (now === item.href ? null : now))
      if (openRef.current !== item.href) return
      setNote(r.ok ? (r.error as string) || '' : (r.error as string) || 'The item could not be read.', !r.ok)
    })
  }

  // Opening an item reads its values when nothing fresh is cached. An old read
  // stays on screen meanwhile.
  useEffect(() => {
    if (open && !detailFresh(detail, Date.now())) readValues(open, false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openHref])

  const rows: Row[] = open
    ? detail && detail.values.length
      ? detail.values.map((v: SkuValue) => ({ label: v.label, points: v.points, available: v.available, href: v.href }))
      : reading ? [] : [{ label: '', points: open.points, available: open.available, href: open.href }]
    : []

  const refreshing = busy === 'REFRESH_REDEEM_CATALOG'
  const goalOn = (row: Row) =>
    settings.goalMode === 'redeem' && !!open && settings.goalRedeemTitle === (detail?.title || open.title).slice(0, 100) && settings.goalRedeemLabel === row.label

  const setGoal = (row: Row, pushBing: boolean) => {
    if (!open) return
    setConfirm(null)
    setNote('Setting the goal…')
    send({ type: 'SET_REDEEM_GOAL', title: detail?.title || open.title, label: row.label, pts: row.points ?? 0, href: row.href, pushBing })
      .then((r) => setNote(r.ok ? (r.note as string) || 'Goal set.' : (r.error as string) || 'The goal could not be set.', !r.ok))
  }

  const redeem = (row: Row) => {
    if (!open) return
    setConfirm(null)
    setNote('Opening the page — Redeem now is pressed there, nothing else.')
    send({ type: 'REDEEM_ITEM', href: row.href, label: row.label, title: titleOf(open, row), pts: row.points })
      .then((r) => { if (!r.ok) setNote((r.error as string) || 'The page could not be opened.', true) })
  }

  return (
    <div className="rb">
      <AnimatePresence mode="wait" initial={false}>
        {open ? (
          <motion.div key="item" className="rb-pane" initial={{ opacity: 0, x: 16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -16 }} transition={{ duration: 0.18 }}>
            <div className="rb-head">
              <button type="button" className="rb-back" onClick={() => { setOpenHref(null); setConfirm(null); setNote('') }}>← All items</button>
              <ActionButton busy={reading} disabled={reading} onClick={() => readValues(open, true)}>Refresh values</ActionButton>
            </div>
            <h3 className="rb-title" dir="auto">{detail?.title || open.title}</h3>
            <ul className="rb-values">
              {rows.map((row) => {
                const verdict = affordVerdict(balance, row.points, row.available)
                const goal = goalOn(row)
                return (
                  <li key={row.label || row.href} className={`rb-value rb-value--${verdict.state}`}>
                    <div className="rb-value-main">
                      <span className="rb-value-label" dir="auto">{row.label || (detail ? 'Standard' : 'Listed price')}</span>
                      <span className="rb-value-cost">{row.points != null ? `${formatNumber(row.points)} pts` : '—'}</span>
                      <span className={`rb-chip rb-chip--${verdict.state}`}>{verdictText(verdict.state, verdict.needs)}</span>
                    </div>
                    <div className="rb-value-actions">
                      <ActionButton disabled={goal} onClick={() => (settings.syncBingGoal ? setConfirm({ kind: 'goal', value: row }) : setGoal(row, false))}>
                        {goal ? 'Current goal' : 'Set as goal'}
                      </ActionButton>
                      <ActionButton
                        kind="primary"
                        disabled={verdict.state !== 'afford'}
                        title={verdict.state === 'afford' ? 'Spend points on this' : verdict.state === 'soldout' ? 'Sold out' : verdict.state === 'short' ? 'Not enough points' : 'Refresh stats to check your balance'}
                        onClick={() => setConfirm({ kind: 'redeem', value: row })}
                      >
                        Redeem
                      </ActionButton>
                    </div>
                    {confirm && confirm.value.label === row.label && (
                      <div className="rb-confirm" role="alertdialog">
                        {confirm.kind === 'redeem' ? (
                          <>
                            <p>Spend {formatNumber(row.points ?? 0)} pts on {titleOf(open, row)}? Bing asks for its own final confirm after this.</p>
                            <div className="btn-row">
                              <ActionButton kind="primary" onClick={() => redeem(row)}>Spend points</ActionButton>
                              <ActionButton onClick={() => setConfirm(null)}>Cancel</ActionButton>
                            </div>
                          </>
                        ) : (
                          <>
                            <p>Also set this as your goal on Bing? Bing may move points from your current goal.</p>
                            <div className="btn-row">
                              <ActionButton kind="primary" onClick={() => setGoal(row, true)}>Set on both</ActionButton>
                              <ActionButton onClick={() => setGoal(row, false)}>Extension only</ActionButton>
                              <ActionButton onClick={() => setConfirm(null)}>Cancel</ActionButton>
                            </div>
                          </>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ul>
            {reading && <><Skeleton rows={2} /><p className="muted small" role="status">Reading the values from the page…</p></>}
          </motion.div>
        ) : (
          <motion.div key="list" className="rb-pane" initial={{ opacity: 0, x: -16 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 16 }} transition={{ duration: 0.18 }}>
            <div className="rb-head">
              <input
                className="rb-search"
                type="search"
                placeholder="Search the catalog"
                aria-label="Search the catalog"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <ActionButton
                busy={refreshing}
                disabled={refreshing}
                onClick={() => { setNote('Reading every redeem section…'); send({ type: 'REFRESH_REDEEM_CATALOG' }).then((r) => setNote(r.ok ? '' : (r.error as string) || 'The catalog could not be read.', !r.ok)) }}
              >
                Refresh
              </ActionButton>
            </div>
            {items.length === 0 ? (
              <EmptyState title="No catalog yet" hint="Refresh reads every Redeem section once." />
            ) : shown.length === 0 ? (
              <EmptyState title={`Nothing matches “${query}”`} hint="Try a shorter word." action={<button type="button" className="rb-back" onClick={() => setQuery('')}>Clear search</button>} />
            ) : (
              <ul className="rb-list">
                {shown.map((item) => {
                  const verdict = affordVerdict(balance, item.points, item.available)
                  return (
                    <li key={item.sku || item.href}>
                      <button type="button" className={`rb-row rb-row--${verdict.state}`} onClick={() => { setOpenHref(item.href); setNote('') }}>
                        <span className="rb-row-title" dir="auto">{item.title}</span>
                        <span className="rb-row-tag">{CATEGORY_LABEL[item.category] || item.category}</span>
                        <span className="rb-row-pts">{item.points != null ? `${formatNumber(item.points)} pts` : '—'}</span>
                        <span className={`rb-chip rb-chip--${verdict.state}`}>{verdictText(verdict.state, verdict.needs)}</span>
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {note && <p className={`muted small rb-note${noteState.error ? ' rb-note--error' : ''}`} role="status" dir="auto">{note}</p>}
    </div>
  )
}

function titleOf(item: CatalogItem, row: Row): string {
  return row.label && !item.title.includes(row.label) ? `${item.title} (${row.label})` : item.title
}

function verdictText(state: string, needs: number | null): string {
  if (state === 'afford') return 'can afford'
  if (state === 'short') return `needs ${formatNumber(needs ?? 0)} more`
  if (state === 'soldout') return 'sold out'
  return 'balance unknown'
}

