import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { Dialog, DialogSurface, mergeClasses } from '@fluentui/react-components'

/**
 * A Fluent Dialog that is open while mounted. `onDismiss` (Escape / backdrop
 * click) is optional: without it the dialog is an alert dialog, so forms with
 * unsaved drafts require an explicit choice. Compose the content with
 * Fluent's DialogBody, DialogTitle, DialogContent and DialogActions.
 */
export default function Modal({
  label,
  onDismiss,
  size = 'small',
  className,
  children,
}: {
  label: string
  onDismiss?: () => void
  size?: 'small' | 'large'
  className?: string
  children: ReactNode
}) {
  // Return focus to whatever opened the dialog (e.g. a menu's trigger button).
  const [returnFocus] = useState(() =>
    typeof document === 'undefined'
      ? null
      : (document.activeElement as HTMLElement | null),
  )
  const dismiss = useRef(onDismiss)
  useEffect(() => {
    dismiss.current = onDismiss
  })
  useEffect(
    () => () => {
      if (returnFocus?.isConnected) returnFocus.focus()
    },
    [returnFocus],
  )

  // When a dialog opens right after another closed, Fluent's focus manager
  // can still consider the old dialog active, leave the new one aria-hidden,
  // and park focus on the surface. Moving focus to the first control inside
  // activates the new dialog so it is exposed to assistive technology.
  const surface = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const node = surface.current
      if (!node || document.activeElement !== node) return
      node
        .querySelector<HTMLElement>(
          'input:not([disabled]), textarea:not([disabled]), button:not([disabled]), [tabindex]:not([tabindex="-1"])',
        )
        ?.focus()
    })
    return () => window.clearTimeout(timer)
  }, [])

  return (
    <Dialog
      open
      modalType={onDismiss ? 'modal' : 'alert'}
      onOpenChange={(_, data) => {
        if (!data.open) dismiss.current?.()
      }}
    >
      <DialogSurface
        ref={surface}
        aria-label={label}
        className={mergeClasses('modal', `modal-${size}`, className)}
      >
        {children}
      </DialogSurface>
    </Dialog>
  )
}
