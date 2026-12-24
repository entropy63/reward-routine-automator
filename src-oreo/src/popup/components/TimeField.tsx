import { useEffect, useState } from 'react'

// A time input that saves on blur or Enter, like NumberField. Saving on every
// change let the stored value come back mid-typing and reset the field, so
// "11:30 PM" ended up as another time.
export function TimeField({ value, onCommit, ariaLabel }: { value: string; onCommit: (time: string) => void; ariaLabel: string }) {
  const [text, setText] = useState(value)
  useEffect(() => { setText(value) }, [value])
  return (
    <input
      className="backup-time"
      type="time"
      aria-label={ariaLabel}
      value={text}
      onChange={(e) => { if (e.target.value) setText(e.target.value) }}
      onBlur={() => { if (text !== value) onCommit(text) }}
      onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur() }}
    />
  )
}
