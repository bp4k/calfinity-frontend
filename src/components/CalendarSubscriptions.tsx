import { useEffect, useRef, useState } from 'react'
import {
  Body1,
  Button,
  Caption1,
  Field,
  Input,
  Spinner,
} from '@fluentui/react-components'
import Icon from './Icons'
import { ErrorBar } from './ui'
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
  embedded = false,
}: {
  calendarId: string
  accessToken: string
  /** Shows the links immediately (for use inside a dialog) instead of behind a toggle. */
  embedded?: boolean
}) {
  const [subscriptions, setSubscriptions] = useState<Subscription[] | null>(
    null,
  )
  const [created, setCreated] = useState<CreatedSubscription | null>(null)
  const [open, setOpen] = useState(embedded)
  const [busy, setBusy] = useState(embedded)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  const path = `calendars/${encodeURIComponent(calendarId)}/subscriptions`
  useEffect(() => () => pending.current?.abort(), [])
  const loadOnMount = useRef(embedded)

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
  useEffect(() => {
    if (!loadOnMount.current) return
    const timer = window.setTimeout(() => void load())
    return () => {
      window.clearTimeout(timer)
      pending.current?.abort()
      pending.current = null
    }
    // Runs once on mount; `load` is recreated on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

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
      {!embedded && (
        <Button
          type="button"
          icon={<Icon name="link" size={16} />}
          aria-expanded={open}
          onClick={() => {
            setOpen(!open)
            if (!open && !subscriptions) void load()
          }}
        >
          Manage subscription links
        </Button>
      )}
      {open && (
        <div aria-busy={busy} className="dialog-stack">
          <Body1 as="p">
            Add a subscription link to an external calendar app to receive
            updates. Anyone with the link can read this calendar.
          </Body1>
          {error && <ErrorBar>{error}</ErrorBar>}
          {subscriptions ? (
            <>
              <Button
                type="button"
                appearance="primary"
                icon={<Icon name="add" size={16} />}
                className="align-start"
                disabled={busy}
                onClick={() => void create()}
              >
                Create subscription link
              </Button>
              {created && (
                <Field label="Copy this link now. It is shown once.">
                  <Input
                    readOnly
                    className="code-input"
                    value={
                      new URL(
                        `${base}/${created.feedPath}`,
                        window.location.origin,
                      ).href
                    }
                    onFocus={(event) => event.currentTarget.select()}
                  />
                </Field>
              )}
              {subscriptions.length > 0 && (
                <ul>
                  {subscriptions.map((subscription) => (
                    <li key={subscription.id}>
                      <Caption1>
                        Created{' '}
                        {new Date(subscription.createdAt).toLocaleString()}
                      </Caption1>
                      <Button
                        type="button"
                        size="small"
                        appearance="subtle"
                        className="danger-text"
                        icon={<Icon name="trash" size={14} />}
                        disabled={busy}
                        onClick={() => void revoke(subscription.id)}
                      >
                        Revoke link
                      </Button>
                    </li>
                  ))}
                </ul>
              )}
            </>
          ) : busy ? (
            <div role="status">
              <Spinner size="tiny" label="Loading subscriptions…" />
            </div>
          ) : (
            <Button type="button" onClick={() => void load()}>
              Retry loading subscriptions
            </Button>
          )}
        </div>
      )}
    </section>
  )
}
