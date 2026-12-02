import { useEffect, useRef, useState } from 'react'
import { Body1, Button } from '@fluentui/react-components'
import Icon from './Icons'
import { DangerButton, ErrorBar } from './ui'
import { api, ApiError } from '../lib/api'

export default function LeaveCalendar({
  accessToken,
  calendarId,
  name,
  disabled,
  onLeft,
  onBusyChange,
  onSessionExpired,
  startConfirming = false,
  onCancel,
}: {
  accessToken: string
  calendarId: string
  name: string
  disabled: boolean
  onLeft: () => void
  onBusyChange: (busy: boolean) => void
  onSessionExpired: () => void
  /** Opens directly on the confirmation step (when shown in a dialog). */
  startConfirming?: boolean
  /** Called by "Keep membership" instead of returning to the Leave button. */
  onCancel?: () => void
}) {
  const [confirm, setConfirm] = useState(startConfirming)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function leave() {
    if (disabled || pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    onBusyChange(true)
    setError('')
    try {
      await api.request(
        `calendars/${encodeURIComponent(calendarId)}/members/me`,
        {
          method: 'DELETE',
          accessToken,
          signal: controller.signal,
        },
      )
      if (!controller.signal.aborted) onLeft()
    } catch (reason) {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 401) {
        setError(
          'Your session has expired. Sign in again to leave this calendar.',
        )
        onSessionExpired()
      } else {
        setError(
          'Unable to confirm leaving. Refresh your calendars before trying again; the request may have reached the server.',
        )
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  return (
    <section aria-label="Leave shared calendar" aria-busy={busy}>
      {error && <ErrorBar>{error}</ErrorBar>}
      {confirm ? (
        <>
          <Body1 as="p">
            Leave {name}? You will need a new invitation to access it again.
          </Body1>
          <div className="actions dialog-actions">
            <Button
              disabled={busy}
              onClick={() => (onCancel ? onCancel() : setConfirm(false))}
            >
              Keep membership
            </Button>
            <DangerButton
              disabled={disabled || busy}
              onClick={() => void leave()}
            >
              Confirm leave
            </DangerButton>
          </div>
        </>
      ) : (
        <Button
          icon={<Icon name="logout" size={16} />}
          disabled={disabled || busy}
          onClick={() => setConfirm(true)}
        >
          Leave calendar
        </Button>
      )}
    </section>
  )
}
