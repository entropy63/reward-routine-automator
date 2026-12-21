import type { ReactNode } from 'react'
import type { PopupWidget as Widget, WidgetSize } from '../lib/widget-layout.ts'
import { WIDGETS } from '../lib/widget-layout.ts'
import { TodayTile } from '../today/TodayTile.tsx'
import { CloseIcon } from './icons.tsx'

// One cell of the Today bento grid. `compact` = a half tile (two per row),
// `wide`/`detailed` = a full row. The tile shell is TodayTile; `bare` lets a
// live-run tile (RunningTile / RunLogTile) bring its own shell. The editing
// controls and saved layout format (v:1) are unchanged.
export function PopupWidget({ widget, editing, first, last, resize, move, remove, title, action, label, bare, lone, children }: {
  widget: Widget; editing: boolean; first: boolean; last: boolean
  resize: (size: WidgetSize) => void; move: (direction: -1 | 1) => void; remove: () => void
  title?: ReactNode; action?: ReactNode; label?: string; bare?: boolean; lone?: boolean; children: ReactNode
}) {
  const name = WIDGETS.find(item => item.id === widget.id)!.title
  const controls = editing && <div className="widget-controls" data-no-escape>
    <label><span className="visually-hidden">Size of {name}</span><select aria-label={`Size of ${name}`} value={widget.size} onChange={event => resize(event.target.value as WidgetSize)}>
      <option value="compact">Compact</option><option value="wide">Wide</option><option value="detailed">Detailed</option>
    </select></label>
    <div><button type="button" className="icon-btn" disabled={first} aria-label={`Move ${name} earlier`} onClick={() => move(-1)}>↑</button>
      <button type="button" className="icon-btn" disabled={last} aria-label={`Move ${name} later`} onClick={() => move(1)}>↓</button></div>
  </div>
  return <div className={`popup-widget popup-widget--${widget.size}${editing ? ' popup-widget--editing' : ''}${lone ? ' popup-widget--lone' : ''}`} data-widget-id={widget.id}>
    {bare ? children : <TodayTile size={widget.size === 'compact' ? 'half' : 'wide'} className={`widget-${widget.id}`} title={title ?? name} label={label}
      action={editing ? <button type="button" className="icon-btn widget-remove" onClick={remove} aria-label={`Remove ${name}`} title={`Remove ${name}`}><CloseIcon aria-hidden="true" /></button> : action}>
      {controls}
      {children}
    </TodayTile>}
  </div>
}
