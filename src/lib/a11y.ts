import type { KeyboardEvent } from 'react'

/** Props that make a clickable <div>/<tr> usable with keyboard and screen readers. */
export const clickable = (onClick: () => void) => ({
  role: 'button' as const,
  tabIndex: 0,
  onClick,
  onKeyDown: (e: KeyboardEvent) => {
    if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onClick() }
  },
})
