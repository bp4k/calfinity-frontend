import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'

export default function LeaveCalendar({
  accessToken,
  calendarId,
  name,
  disabled,
  onLeft,
  onBusyChange,
  onSessionExpired,
}: {
  accessToken: string
  calendarId: string
  name: string
  disabled: boolean
  onLeft: () => void
  onBusyChange: (busy: boolean) => void
  onSessionExpired: () => void
}) {
  const [confirm, setConfirm] = useState(false)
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
      {error && <p role="alert">{error}</p>}
      {confirm ? (
        <>
          <p>
            Leave {name}? You will need a new invitation to access it again.
          </p>
          <button
            className="danger"
            disabled={disabled || busy}
            onClick={() => void leave()}
          >
            Confirm leave
          </button>
          <button disabled={busy} onClick={() => setConfirm(false)}>
            Keep membership
          </button>
        </>
      ) : (
        <button disabled={disabled || busy} onClick={() => setConfirm(true)}>
          Leave calendar
        </button>
      )}
    </section>
  )
}
