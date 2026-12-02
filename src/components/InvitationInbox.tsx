import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import type { MemberRole, Membership } from '../lib/api/sharing'

interface Invitation {
  calendarId: string
  calendarName: string
  role: MemberRole
  createdAt: string
}

export default function InvitationInbox({
  accessToken,
  disabled,
  onAccepted,
  onSessionExpired,
  onBusyChange,
}: {
  accessToken: string
  disabled: boolean
  onAccepted: () => void
  onSessionExpired: () => void
  onBusyChange: (busy: boolean) => void
}) {
  const [open, setOpen] = useState(false)
  const [invitations, setInvitations] = useState<Invitation[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [declining, setDeclining] = useState<Invitation | null>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(() => () => pending.current?.abort(), [])

  async function request(action: (signal: AbortSignal) => Promise<void>) {
    if (pending.current || disabled) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    onBusyChange(true)
    setError('')
    setNotice('')
    try {
      await action(controller.signal)
    } catch (reason) {
      if (controller.signal.aborted) return
      const status = reason instanceof ApiError ? reason.status : undefined
      setError(
        status === 401
          ? 'Your session has expired. Sign in again to view invitations.'
          : status === 403 || status === 404
            ? 'This invitation is no longer available. Refresh invitations.'
            : 'Unable to update invitations. Try again; a failed response may still have reached the server.',
      )
      if (status === 401) onSessionExpired()
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setBusy(false)
        onBusyChange(false)
      }
    }
  }

  function load() {
    setDeclining(null)
    return request(async (signal) => {
      const result = await api.request<Invitation[]>('invitations', {
        accessToken,
        signal,
      })
      if (!result) throw new Error('Missing invitations')
      if (!signal.aborted) setInvitations(result)
    })
  }

  function accept(invitation: Invitation) {
    setDeclining(null)
    return request(async (signal) => {
      const membership = await api.request<Membership>(
        `invitations/${encodeURIComponent(invitation.calendarId)}/accept`,
        { method: 'POST', accessToken, signal },
      )
      if (signal.aborted) return
      if (membership?.status !== 'ACTIVE')
        throw new Error('Invitation was not accepted')
      setInvitations(
        (previous) =>
          previous?.filter(
            (item) => item.calendarId !== invitation.calendarId,
          ) ?? [],
      )
      setNotice(`Joined ${invitation.calendarName}.`)
      onAccepted()
    })
  }

  function decline(invitation: Invitation) {
    return request(async (signal) => {
      await api.request(
        `calendars/${encodeURIComponent(invitation.calendarId)}/members/me`,
        { method: 'DELETE', accessToken, signal },
      )
      if (signal.aborted) return
      setInvitations(
        (previous) =>
          previous?.filter(
            (item) => item.calendarId !== invitation.calendarId,
          ) ?? [],
      )
      setDeclining(null)
      setNotice(`Declined invitation to ${invitation.calendarName}.`)
    })
  }

  return (
    <section aria-label="Calendar invitations" aria-busy={busy}>
      <button
        type="button"
        disabled={disabled || busy}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open)
          if (!open && invitations === null) void load()
        }}
      >
        Invitations
      </button>
      {open && (
        <div>
          <h3>Pending invitations</h3>
          {error && <p role="alert">{error}</p>}
          {notice && <p role="status">{notice}</p>}
          {busy && <p role="status">Updating invitations...</p>}
          <button
            type="button"
            disabled={disabled || busy}
            onClick={() => void load()}
          >
            Refresh invitations
          </button>
          {invitations?.length === 0 && <p>No pending invitations.</p>}
          {!!invitations?.length && (
            <ul>
              {invitations.map((invitation) => (
                <li key={invitation.calendarId}>
                  <span>
                    {invitation.calendarName} - {invitation.role.toLowerCase()}
                  </span>{' '}
                  <button
                    type="button"
                    disabled={disabled || busy}
                    aria-label={`Accept invitation to ${invitation.calendarName}`}
                    onClick={() => void accept(invitation)}
                  >
                    Accept invitation
                  </button>
                  <button
                    type="button"
                    disabled={disabled || busy}
                    aria-label={`Decline invitation to ${invitation.calendarName}`}
                    onClick={() => setDeclining(invitation)}
                  >
                    Decline invitation
                  </button>
                </li>
              ))}
            </ul>
          )}
          {declining && (
            <section aria-label="Confirm invitation decline">
              <p>Decline the invitation to {declining.calendarName}?</p>
              <button
                disabled={disabled || busy}
                onClick={() => void decline(declining)}
              >
                Confirm decline
              </button>
              <button disabled={busy} onClick={() => setDeclining(null)}>
                Keep invitation
              </button>
            </section>
          )}
        </div>
      )}
    </section>
  )
}
