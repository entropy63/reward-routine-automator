export const POPUP_WIDGET_KEY = 'popupWidgetLayout'
export const WIDGETS = [
  { id: 'balance', title: 'Balance' },
  { id: 'search', title: 'Search points' },
  { id: 'streaks', title: "Today's streaks" },
  { id: 'history', title: 'Points history' },
  { id: 'goal', title: 'Points goal' },
  { id: 'plan', title: 'Next routine' },
] as const
export type WidgetId = typeof WIDGETS[number]['id']
export type WidgetSize = 'compact' | 'wide' | 'detailed'
export interface PopupWidget { id: WidgetId; size: WidgetSize }
/** `s: 1` = the Search points widget has been offered to this layout (see migrateSearch); saves always write it. */
export interface PopupWidgetLayout { v: 1; items: PopupWidget[]; s?: 1 }

/**
 * Oreo's default board: Points (wide), then Search ring + Goal gauge as two
 * half tiles side by side, then Streaks and the next routine. Without a goal the
 * ring takes the whole row. Points history is folded into the Points tile's bars
 * (it stays in the chooser as its own widget). Saved layout format is still v:1.
 */
export function defaultWidgets(hasGoal = false): PopupWidget[] {
  return [
    { id: 'balance', size: 'wide' },
    { id: 'search', size: hasGoal ? 'compact' : 'wide' },
    ...(hasGoal ? [{ id: 'goal', size: 'compact' } as PopupWidget] : []),
    { id: 'streaks', size: 'wide' },
    { id: 'plan', size: 'wide' },
  ]
}

/** Pair up compact widgets: true when this item is a half tile with no partner (it should span the row). */
export function lonelyCompact(items: PopupWidget[], index: number): boolean {
  if (items[index]?.size !== 'compact') return false
  let run = 0
  for (let i = index; i >= 0 && items[i].size === 'compact'; i--) run++
  const after = items[index + 1]?.size === 'compact'
  return run % 2 === 1 && !after
}

/** An explicit empty board stays empty; malformed documents use safe defaults. */
export function normalizeWidgets(raw: unknown, hasGoal = false): PopupWidget[] {
  if (!raw || typeof raw !== 'object' || (raw as PopupWidgetLayout).v !== 1 || !Array.isArray((raw as PopupWidgetLayout).items)) return defaultWidgets(hasGoal)
  const result: PopupWidget[] = []
  for (const item of (raw as PopupWidgetLayout).items) {
    if (!item || !WIDGETS.some(widget => widget.id === item.id) || result.some(widget => widget.id === item.id)) continue
    result.push({ id: item.id, size: ['compact', 'wide', 'detailed'].includes(item.size) ? item.size : 'wide' })
  }
  return (raw as PopupWidgetLayout).s === 1 ? result : migrateSearch(result)
}

/**
 * One-time migration for layouts saved before Oreo (no `s` flag): add the Search
 * points ring next to the goal (before it), else after Points. An explicit empty
 * board stays empty. The first save writes `s: 1`, so removing the ring later
 * is never undone.
 */
export function migrateSearch(items: PopupWidget[]): PopupWidget[] {
  if (items.length === 0 || items.some(item => item.id === 'search')) return items
  const goal = items.findIndex(item => item.id === 'goal')
  const balance = items.findIndex(item => item.id === 'balance')
  const at = goal >= 0 ? goal : balance >= 0 ? balance + 1 : 0
  const size: WidgetSize = goal >= 0 && items[goal].size === 'compact' ? 'compact' : 'wide'
  return [...items.slice(0, at), { id: 'search', size }, ...items.slice(at)]
}

export function resizeWidget(items: PopupWidget[], id: WidgetId, size: WidgetSize): PopupWidget[] {
  return items.map(item => item.id === id ? { ...item, size } : item)
}

export function moveWidget(items: PopupWidget[], id: WidgetId, direction: -1 | 1): PopupWidget[] {
  const index = items.findIndex(item => item.id === id)
  const next = index + direction
  if (index < 0 || next < 0 || next >= items.length) return items
  const result = [...items]
  ;[result[index], result[next]] = [result[next], result[index]]
  return result
}
