import { useId } from 'react'
import type { ReactNode } from 'react'
import { motion } from 'framer-motion'
import { cardVariants } from '../fx/motion-presets.ts'
import { ChevronDownIcon } from './icons.tsx'

// One expandable Settings category: a card whose header is a real button
// (aria-expanded / aria-controls) inside a heading. The body stays mounted
// when closed so a half-finished backup review or a scroll position survives
// a collapse; `inert` + visibility keep it out of tab order and the
// accessibility tree. The slide is pure CSS under [data-motion='on'], so
// Animations off, Low power mode and prefers-reduced-motion all make it instant.
export function SettingsSection({
  title,
  summary,
  icon,
  open,
  onToggle,
  noEscape,
  children,
}: {
  title: string
  summary: string
  icon: ReactNode
  open: boolean
  onToggle: () => void
  // The header that leads to a must-stay-reachable control (the mouse-escape
  // switch) opts out of the dodging troll too.
  noEscape?: boolean
  children: ReactNode
}) {
  const uid = useId()
  const titleId = `${uid}-t`
  const summaryId = `${uid}-s`
  const bodyId = `${uid}-b`
  return (
    <motion.section className={`card set-section${open ? ' set-section--open' : ''}`} variants={cardVariants}>
      <h2 className="set-section-heading">
        <button
          type="button"
          className="set-section-btn"
          aria-expanded={open}
          aria-controls={bodyId}
          aria-labelledby={titleId}
          aria-describedby={summaryId}
          data-no-escape={noEscape ? '' : undefined}
          onClick={onToggle}
        >
          <span className="set-section-icon" aria-hidden="true">{icon}</span>
          <span className="set-section-text">
            <span className="set-section-title" id={titleId}>{title}</span>
            <span className="set-section-summary" id={summaryId}>{summary}</span>
          </span>
          <span className="set-section-chev" aria-hidden="true"><ChevronDownIcon /></span>
        </button>
      </h2>
      <div className="set-section-region" id={bodyId} role="region" aria-labelledby={titleId} inert={!open}>
        <div className="set-section-clip">
          <div className="set-body">{children}</div>
        </div>
      </div>
    </motion.section>
  )
}
