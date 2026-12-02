import { useEffect, useRef, useState } from 'react'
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
}: {
  accessToken: string
  disabled: boolean
  onSessionExpired: () => void
}) {
  const [open, setOpen] = useState(false)
  const [credentials, setCredentials] = useState<Credential[] | null>(null)
  const [created, setCreated] = useState<CreatedCredential | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])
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
    <section aria-label="CalDAV access" aria-busy={busy}>
      <button
        type="button"
        aria-expanded={open}
        disabled={busy || disabled}
        onClick={() => {
          setOpen(!open)
          setCreated(null)
          if (!open && credentials === null) void load()
        }}
      >
        Connect a calendar app
      </button>
      {open && (
        <div>
          <h3>Two-way CalDAV sync</h3>
          <p>
            Add a CalDAV account in Apple Calendar or an Android CalDAV client
            such as DAVx5. Enter the server, username, and app password below.
            This access covers your owned and accepted shared calendars; viewers
            remain read-only.
          </p>
          <label>
            CalDAV server
            <input
              readOnly
              value={server}
              onFocus={(event) => event.currentTarget.select()}
            />
          </label>
          <p>
            Phone setup requires a reachable HTTPS server. Sync timing depends
            on your calendar app. Use the web app to create calendars and manage
            sharing.
          </p>
          <p>
            Recurring events use the same bounded rules as Calfinity. Edit the
            whole series; individual-instance changes and never-ending rules are
            not supported.
          </p>
          {error && <p role="alert">{error}</p>}
          {busy && <p role="status">Updating CalDAV access...</p>}
          <button
            type="button"
            disabled={busy || disabled}
            onClick={() => void load()}
          >
            Refresh CalDAV access
          </button>
          {credentials !== null && (
            <>
              <button
                type="button"
                disabled={busy || disabled}
                onClick={() => void create()}
              >
                Generate app password
              </button>
              {created && (
                <div>
                  <p>
                    Copy these credentials now. The password is shown only once
                    and is hidden when you close this panel. Use a separate
                    password for each device.
                  </p>
                  <label>
                    CalDAV username
                    <input
                      readOnly
                      value={created.id}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                  <label>
                    CalDAV app password
                    <input
                      readOnly
                      value={created.password}
                      onFocus={(event) => event.currentTarget.select()}
                    />
                  </label>
                </div>
              )}
              {credentials.length === 0 && <p>No app passwords.</p>}
              <ul>
                {credentials.map((credential) => (
                  <li key={credential.id}>
                    <span>
                      {credential.id} -{' '}
                      {new Date(credential.createdAt).toLocaleString()}
                    </span>{' '}
                    <button
                      type="button"
                      disabled={busy || disabled}
                      aria-label={`Revoke app password ${credential.id}`}
                      onClick={() => void revoke(credential.id)}
                    >
                      Revoke app password
                    </button>
                  </li>
                ))}
              </ul>
              <p>
                Revoking an app password stops future access from devices using
                it. It does not remove calendar copies already downloaded to a
                device.
              </p>
            </>
          )}
        </div>
      )}
    </section>
  )
}
