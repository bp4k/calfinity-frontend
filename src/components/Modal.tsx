import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'

/**
 * Centered dialog with a dimmed backdrop. `onDismiss` (Escape / backdrop click)
 * is optional so forms with unsaved drafts can require an explicit choice.
 */
export default function Modal({
  label,
  onDismiss,
  size = 'small',
  children,
}: {
  label: string
  onDismiss?: () => void
  size?: 'small' | 'large'
  children: ReactNode
}) {
  const dialog = useRef<HTMLDivElement>(null)
  const [returnFocus] = useState(() =>
    typeof document === 'undefined'
      ? null
      : (document.activeElement as HTMLElement | null),
  )
  const dismiss = useRef(onDismiss)
  useEffect(() => {
    dismiss.current = onDismiss
  })

  useEffect(() => {
    const node = dialog.current
    if (node && !node.contains(document.activeElement)) node.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape' && dismiss.current) {
        event.stopPropagation()
        dismiss.current()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('keydown', onKey)
      if (returnFocus?.isConnected) returnFocus.focus()
    }
  }, [returnFocus])

  return (
    <div
      className="modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) dismiss.current?.()
      }}
    >
      <div
        ref={dialog}
        className={`modal modal-${size}`}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>
  )
}
