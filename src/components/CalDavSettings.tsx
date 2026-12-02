import { useEffect, useRef, useState } from 'react'
import {
  Body1,
  Button,
  Caption1,
  Field,
  Input,
  MessageBar,
  MessageBarBody,
  Spinner,
  Subtitle2,
  Title3,
} from '@fluentui/react-components'
import Icon from './Icons'
import { ErrorBar } from './ui'
import { api, ApiError } from '../lib/api'

interface Credential {
  id: string
  createdAt: string
}
interface CreatedCredential extends Credential {
  password: string
  serverPath: string
}

export default function CalDavSettings({
  accessToken,
  disabled,
  onSessionExpired,
  embedded = false,
}: {
  accessToken: string
  disabled: boolean
  onSessionExpired: () => void
  /** Shows the setup immediately (for use inside a dialog) instead of behind a toggle. */
  embedded?: boolean
}) {
  const [open, setOpen] = useState(embedded)
  const [credentials, setCredentials] = useState<Credential[] | null>(null)
  const [created, setCreated] = useState<CreatedCredential | null>(null)
  const [busy, setBusy] = useState(embedded && !disabled)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
  const loadOnMount = useRef(embedded && !disabled)
  const server = new URL(
    '/caldav/',
    new URL(
      import.meta.env.VITE_API_BASE_URL || '/api/v1',
      window.location.origin,
    ),
  ).href

  async function request(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.current || disabled) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    try {
      await action(controller.signal)
    } catch (reason) {
      if (controller.signal.aborted) return
      if (reason instanceof ApiError && reason.status === 401)
        onSessionExpired()
      setError(
        'Unable to manage CalDAV access. Refresh the list before retrying an uncertain change.',
      )
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setBusy(false)
      }
    }
  }
  function load() {
    return request(async (signal) => {
      const result = await api.request<Credential[]>('caldav-credentials', {
        accessToken,
        signal,
      })
      if (!result) throw new Error('Missing credentials')
      if (!signal.aborted) setCredentials(result)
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
      const result = await api.request<CreatedCredential>(
        'caldav-credentials',
        { method: 'POST', accessToken, signal },
      )
      if (!result?.password) throw new Error('Missing app password')
      if (signal.aborted) return
      setCreated(result)
      setCredentials((previous) => [
        { id: result.id, createdAt: result.createdAt },
        ...(previous ?? []),
      ])
    })
  }
  function revoke(id: string) {
    return request(async (signal) => {
      await api.request(`caldav-credentials/${encodeURIComponent(id)}`, {
        method: 'DELETE',
        accessToken,
        signal,
      })
      if (signal.aborted) return
      setCredentials(
        (previous) => previous?.filter((item) => item.id !== id) ?? [],
      )
      setCreated((previous) => (previous?.id === id ? null : previous))
    })
  }
  return (
    <section
      aria-label="CalDAV access"
      aria-busy={busy}
      className={embedded ? 'caldav-settings' : undefined}
    >
      {!embedded && (
        <Button
          type="button"
          icon={<Icon name="sync" size={16} />}
          aria-expanded={open}
          disabled={busy || disabled}
          onClick={() => {
            setOpen(!open)
            setCreated(null)
            if (!open && credentials === null) void load()
          }}
        >
          Connect a calendar app
        </Button>
      )}
      {open && (
        <div className="dialog-stack">
          {embedded ? (
            <Title3 as="h3">Connect a calendar app</Title3>
          ) : (
            <Subtitle2 as="h3">Two-way CalDAV sync</Subtitle2>
          )}
          <Body1 as="p">
            Add a CalDAV account in Apple Calendar or an Android CalDAV client
            such as DAVx5. Enter the server, username, and app password below.
            This access covers your owned and accepted shared calendars; viewers
            remain read-only.
          </Body1>
          <Field label="CalDAV server">
            <Input
              readOnly
              className="code-input"
              value={server}
              onFocus={(event) => event.currentTarget.select()}
            />
          </Field>
          <Caption1 as="p" className="muted">
            Phone setup requires a reachable HTTPS server. Sync timing depends
            on your calendar app. Use the web app to create calendars and manage
            sharing.
          </Caption1>
          <Caption1 as="p" className="muted">
            Recurring events use the same bounded rules as Calfinity. Edit the
            whole series; individual-instance changes and never-ending rules are
            not supported.
          </Caption1>
          {error && <ErrorBar>{error}</ErrorBar>}
          {busy && (
            <div role="status">
              <Spinner size="tiny" label="Updating CalDAV access..." />
            </div>
          )}
          <div className="actions">
            <Button
              type="button"
              icon={<Icon name="refresh" size={14} />}
              disabled={busy || disabled}
              onClick={() => void load()}
            >
              Refresh CalDAV access
            </Button>
            {credentials !== null && (
              <Button
                type="button"
                appearance="primary"
                icon={<Icon name="add" size={14} />}
                disabled={busy || disabled}
                onClick={() => void create()}
              >
                Generate app password
              </Button>
            )}
          </div>
          {credentials !== null && (
            <>
              {created && (
                <MessageBar intent="warning" layout="multiline">
                  <MessageBarBody className="dialog-stack">
                    <span>
                      Copy these credentials now. The password is shown only
                      once and is hidden when you close this panel. Use a
                      separate password for each device.
                    </span>
                    <Field label="CalDAV username">
                      <Input
                        readOnly
                        className="code-input"
                        value={created.id}
                        onFocus={(event) => event.currentTarget.select()}
                      />
                    </Field>
                    <Field label="CalDAV app password">
                      <Input
                        readOnly
                        className="code-input"
                        value={created.password}
                        onFocus={(event) => event.currentTarget.select()}
                      />
                    </Field>
                  </MessageBarBody>
                </MessageBar>
              )}
              {credentials.length === 0 && (
                <Caption1 as="p" className="muted">
                  No app passwords.
                </Caption1>
              )}
              <ul>
                {credentials.map((credential) => (
                  <li key={credential.id}>
                    <Caption1>
                      {credential.id} -{' '}
                      {new Date(credential.createdAt).toLocaleString()}
                    </Caption1>{' '}
                    <Button
                      type="button"
                      size="small"
                      appearance="subtle"
                      className="danger-text"
                      icon={<Icon name="trash" size={14} />}
                      disabled={busy || disabled}
                      aria-label={`Revoke app password ${credential.id}`}
                      onClick={() => void revoke(credential.id)}
                    >
                      Revoke app password
                    </Button>
                  </li>
                ))}
              </ul>
              <Caption1 as="p" className="muted">
                Revoking an app password stops future access from devices using
                it. It does not remove calendar copies already downloaded to a
                device.
              </Caption1>
            </>
          )}
        </div>
      )}
    </section>
  )
}
