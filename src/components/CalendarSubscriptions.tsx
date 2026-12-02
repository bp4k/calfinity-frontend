import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'

interface Subscription {
  id: string
  createdAt: string
}

interface CreatedSubscription extends Subscription {
  feedPath: string
}

export default function CalendarSubscriptions({
  calendarId,
  accessToken,
}: {
  calendarId: string
  accessToken: string
}) {
  const [subscriptions, setSubscriptions] = useState<Subscription[] | null>(
    null,
  )
  const [created, setCreated] = useState<CreatedSubscription | null>(null)
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const path = `calendars/${encodeURIComponent(calendarId)}/subscriptions`
  useEffect(() => () => pending.current?.abort(), [])

  async function request(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.current) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      await action(controller.signal)
    } catch (reason) {
      if (!controller.signal.aborted) {
        setError(
          reason instanceof ApiError && reason.status === 401
            ? 'Your session has expired. Sign in again to manage subscriptions.'
            : 'Unable to manage calendar subscriptions. Try again.',
        )
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setBusy(false)
      }
    }
  }

  function load() {
    return request(async (signal) => {
      const result = await api.request<Subscription[]>(path, {
        accessToken,
        signal,
      })
      if (!signal.aborted) setSubscriptions(result ?? [])
    })
  }

  function create() {
    return request(async (signal) => {
      const result = await api.request<CreatedSubscription>(path, {
        method: 'POST',
        accessToken,
        signal,
      })
      if (!result) throw new Error('Missing subscription')
      if (signal.aborted) return
      setCreated(result)
      setSubscriptions((previous) => [result, ...(previous ?? [])])
    })
  }

  function revoke(id: string) {
    return request(async (signal) => {
      await api.request(`${path}/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        accessToken,
        signal,
      })
      if (signal.aborted) return
      setSubscriptions(
        (previous) => previous?.filter((item) => item.id !== id) ?? [],
      )
      setCreated((previous) => (previous?.id === id ? null : previous))
    })
  }

  const base = (import.meta.env.VITE_API_BASE_URL || '/api/v1')
    .trim()
    .replace(/\/+$/, '')

  return (
    <section aria-label="Calendar subscriptions">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          if (!open && !subscriptions) void load()
        }}
      >
        Manage subscription links
      </button>
      {open && (
        <div aria-busy={busy}>
          <p>
            Add a subscription link to an external calendar app to receive
            updates. Anyone with the link can read this calendar.
          </p>
          {error && <p role="alert">{error}</p>}
          {subscriptions ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void create()}
              >
                Create subscription link
              </button>
              {created && (
                <p>
                  <label>
                    Copy this link now. It is shown once.
                    <input
                      readOnly
                      value={
                        new URL(
                          `${base}/${created.feedPath}`,
                          window.location.origin,
                        ).href
                      }
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                </p>
              )}
              {subscriptions.length > 0 && (
                <ul>
                  {subscriptions.map((subscription) => (
                    <li key={subscription.id}>
                      Created{' '}
                      {new Date(subscription.createdAt).toLocaleString()}
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void revoke(subscription.id)}
                      >
                        Revoke link
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : busy ? (
            <p role="status">Loading subscriptions…</p>
          ) : (
            <button type="button" onClick={() => void load()}>
              Retry loading subscriptions
            </button>
          )}
        </div>
      )}
    </section>
  )
}
