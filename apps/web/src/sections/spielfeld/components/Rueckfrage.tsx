import { type ReactNode, type RefObject, useEffect, useRef } from 'react'

/**
 * A question that must be answered before play goes on. Tab stays on its buttons, the first of
 * them (the harmless one) starts focused. Closing it returns the focus, unless `leaves` was set:
 * then the answer moved the player on, and the board's shortcuts must work right away.
 */
export function Rueckfrage({
  labelledBy,
  className,
  leaves,
  children,
}: {
  labelledBy: string
  className: string
  leaves?: RefObject<boolean>
  children: ReactNode
}) {
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const root = ref.current!
    const previous = document.activeElement as HTMLElement | null
    const buttons = () => [...root.querySelectorAll<HTMLElement>('button:not([disabled])')]
    buttons()[0]?.focus()
    // On the document: a tap on the text drops the focus, Tab must still not reach the board
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Tab') return
      const items = buttons()
      const at = items.indexOf(document.activeElement as HTMLElement)
      // The game menu lies outside the board and keeps its own Tab order
      const board = root.parentElement?.parentElement
      if (document.activeElement !== document.body && !board?.contains(document.activeElement)) return
      const next = at < 0 ? 0 : (at + (e.shiftKey ? -1 : 1) + items.length) % items.length
      e.preventDefault()
      items[next]?.focus()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (!leaves?.current) previous?.focus()
      if (leaves) leaves.current = false
    }
  }, [leaves])
  return (
    <div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby={labelledBy} className={className}>
      {children}
    </div>
  )
}
