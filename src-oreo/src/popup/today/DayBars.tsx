import type { CSSProperties } from 'react'
import type { DayBars as Model } from './model.ts'

// 14-day earned-points bars. Each bar is a full-height box scaled on Y from
// --h (transform only; origin bottom). Last bar = the gradient. The summary
// line is the text equivalent (also the img's label) and is visually hidden.
export function DayBars({ model }: { model: Model }) {
  if (model.bars.length < 2) return <p className="daybars-empty">{model.text}</p>
  return (
    <div className="daybars" role="img" aria-label={model.text}>
      <div className="daybars__plot" aria-hidden="true">
        {model.bars.map((b, i) => (
          <span key={b.day} className={`daybar${b.last ? ' daybar--last' : ''}${b.pts <= 0 ? ' daybar--zero' : ''}`}
            style={{ '--h': Math.max(b.ratio, b.pts > 0 ? 0.06 : 0.03), '--i': i } as CSSProperties} title={`${b.day}: ${b.pts.toLocaleString('en-US')} pts`} />
        ))}
      </div>
    </div>
  )
}
