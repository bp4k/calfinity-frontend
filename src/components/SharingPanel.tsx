import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError } from '../lib/api'
import type { CalendarRole } from '../lib/api/calendars'
import { createSharingApi } from '../lib/api/sharing'
import type { MemberRole, Membership } from '../lib/api/sharing'

type Operation = 'load' | 'invite' | 'change' | 'remove'
interface Failure {
  message: string
  blocked: boolean
}
function describe(error: unknown, operation: Operation): Failure {
  const status = error instanceof ApiError ? error.status : undefined
  const blocked =
    status === 401 ||
    status === 403 ||
    (status === 404 && operation !== 'invite')
  const messages: Record<number, string> = {
    400:
      operation === 'invite'
        ? 'Enter a valid email and choose Editor or Viewer. You cannot invite yourself.'
        : 'Choose Editor or Viewer. Ownership cannot be transferred.',
    401: 'Your session has expired. Sign in again to continue.',
    403: 'You no longer have permission to view or manage these members. Refresh your calendars.',
    404:
      operation === 'invite'
        ? 'The calendar or email could not be found. Invite someone who has signed in to Calfinity, or refresh your calendars.'
        : 'The calendar or member is no longer available. Refresh your calendars.',
    409:
      operation === 'invite'
        ? 'This person is already a member or has a pending invitation.'
        : 'The calendar owner cannot be changed or removed. Reload members to see the latest roles.',
  }
  return {
    message:
      (status && messages[status]) ||
      'Could not complete this request. Check your connection and try again. If a change may have reached the server, reload members before trying again.',
    blocked,
  }
}

export default function SharingPanel({
  accessToken,
  calendarId,
  role,
  onSessionExpired,
  onRefreshCalendars,
}: {
  accessToken: string
  calendarId: string
  role: CalendarRole
  onSessionExpired: () => void
  onRefreshCalendars: () => void
}) {
  const sharing = useMemo(
    () => createSharingApi(api, accessToken, calendarId),
    [accessToken, calendarId],
  )
  const [members, setMembers] = useState<Membership[]>([])
  const [loading, setLoading] = useState(true)
  const [loadFailed, setLoadFailed] = useState(false)
  const [error, setError] = useState<Failure | null>(null)
  const [reload, setReload] = useState(0)
  const [email, setEmail] = useState('')
  const [inviteRole, setInviteRole] = useState<MemberRole>('VIEWER')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [confirm, setConfirm] = useState<Membership | null>(null)
  const mutation = useRef<AbortController | null>(null)
  const canManage = role === 'OWNER'
  const blocked = error?.blocked ?? false

  useEffect(() => {
    if (role === 'VIEWER') return
    const controller = new AbortController()
    sharing
      .list(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setMembers(result)
        setLoading(false)
      })
      .catch((reason: unknown) => {
        if (controller.signal.aborted) return
        setError(describe(reason, 'load'))
        setLoadFailed(true)
        setLoading(false)
        if (reason instanceof ApiError && reason.status === 401)
          onSessionExpired()
      })
    return () => controller.abort()
  }, [sharing, reload, role, onSessionExpired])
  useEffect(() => () => mutation.current?.abort(), [])

  function reloadMembers() {
    if (blocked) return
    setLoading(true)
    setLoadFailed(false)
    setError(null)
    setNotice('')
    setConfirm(null)
    setReload((value) => value + 1)
  }
  async function mutate(
    operation: Exclude<Operation, 'load'>,
    action: (signal: AbortSignal) => Promise<Membership | void>,
    userId?: string,
  ) {
    if (!canManage || blocked || loading || loadFailed || mutation.current)
      return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setError(null)
    setNotice('')
    try {
      const member = await action(controller.signal)
      if (controller.signal.aborted) return
      if (member)
        setMembers((previous) =>
          previous.some((item) => item.userId === member.userId)
            ? previous.map((item) =>
                item.userId === member.userId
                  ? { ...member, email: member.email ?? item.email }
                  : item,
              )
            : [...previous, { ...member, email: member.email ?? email.trim() }],
        )
      else
        setMembers((previous) =>
          previous.filter((item) => item.userId !== userId),
        )
      if (operation === 'invite') setEmail('')
      setConfirm(null)
      setNotice(
        operation === 'invite'
          ? 'Invitation created. It is pending and does not grant access yet.'
          : operation === 'change'
            ? 'Member role updated.'
            : 'Member removed or invitation revoked.',
      )
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(describe(reason, operation))
      if (reason instanceof ApiError && reason.status === 401)
        onSessionExpired()
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null
        setBusy(false)
      }
    }
  }
  function invite(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (blocked || loading || loadFailed || mutation.current || !canManage)
      return
    if (
      !email.trim() ||
      email.trim().length > 254 ||
      !/^[^\s@]+@[^\s@]+$/.test(email.trim())
    ) {
      setError({
        message: 'Enter a valid email of at most 254 characters.',
        blocked: false,
      })
      return
    }
    void mutate('invite', (signal) => sharing.invite(email, inviteRole, signal))
  }

  if (role === 'VIEWER') return null
  return (
    <section
      className="sharing-panel"
      aria-label="Calendar sharing"
      aria-busy={loading || busy}
    >
      <header className="sharing-header">
        <div>
          <h4>People & access</h4>
          <p>
            {canManage
              ? 'Invite people and manage their access to this calendar.'
              : 'Only the calendar owner can invite people or change access.'}
          </p>
        </div>
        <button disabled={loading || busy || blocked} onClick={reloadMembers}>
          Reload members
        </button>
      </header>
      {error && (
        <div role="alert" className="error">
          <p>{error.message}</p>
          {blocked ? (
            <button onClick={onRefreshCalendars}>Refresh calendars</button>
          ) : loadFailed ? (
            <button onClick={reloadMembers}>Retry loading members</button>
          ) : null}
        </div>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {loading ? (
        <p role="status">Loading members…</p>
      ) : (
        !loadFailed && (
          <>
            <ul className="member-list" aria-label="Calendar members">
              {members.map((member) => (
                <li key={member.userId}>
                  <div className="member-identity">
                    <span className="eyebrow">Email</span>
                    <strong>{member.email || 'Email unavailable'}</strong>
                    <span>
                      {member.role.toLowerCase()} ·{' '}
                      {member.status === 'PENDING'
                        ? 'Pending invitation'
                        : 'Active'}
                    </span>
                  </div>
                  {canManage && member.role !== 'OWNER' && (
                    <div className="actions">
                      <label className="member-role">
                        Role
                        <select
                          aria-label={`Role for ${member.email || 'Email unavailable'}`}
                          disabled={busy || blocked}
                          value={member.role}
                          onChange={(event) => {
                            const nextRole = event.target.value as MemberRole
                            void mutate('change', (signal) =>
                              sharing.changeRole(
                                member.userId,
                                nextRole,
                                signal,
                              ),
                            )
                          }}
                        >
                          <option value="EDITOR">Editor</option>
                          <option value="VIEWER">Viewer</option>
                        </select>
                      </label>
                      <button
                        className="danger"
                        aria-label={`${member.status === 'PENDING' ? 'Revoke invitation' : 'Remove member'} ${member.email || 'Email unavailable'}`}
                        disabled={busy || blocked}
                        onClick={() => {
                          setConfirm(member)
                          setNotice('')
                        }}
                      >
                        {member.status === 'PENDING'
                          ? 'Revoke invitation'
                          : 'Remove member'}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {!members.some((member) => member.role !== 'OWNER') && (
              <p className="muted">No other members yet.</p>
            )}
            {confirm && (
              <section
                className="delete-confirm"
                aria-label="Confirm member removal"
              >
                <h4>
                  {confirm.status === 'PENDING'
                    ? 'Revoke invitation'
                    : 'Remove member'}
                  ?
                </h4>
                <p>
                  {confirm.email || 'This member'} will no longer have access or
                  a pending invitation to this calendar.
                </p>
                <div className="actions">
                  <button
                    className="danger"
                    disabled={busy || blocked}
                    onClick={() =>
                      void mutate(
                        'remove',
                        (signal) => sharing.remove(confirm.userId, signal),
                        confirm.userId,
                      )
                    }
                  >
                    Confirm removal
                  </button>
                  <button disabled={busy} onClick={() => setConfirm(null)}>
                    Keep member
                  </button>
                </div>
              </section>
            )}
            {canManage && (
              <form onSubmit={invite} aria-label="Invite member">
                <h4>Invite someone</h4>
                <p>
                  People must have signed in to Calfinity before they can be
                  invited. Invitations remain pending until the recipient
                  accepts.
                </p>
                <fieldset disabled={busy || blocked}>
                  <label htmlFor="invite-email">Email address</label>
                  <input
                    id="invite-email"
                    type="email"
                    required
                    maxLength={254}
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    autoComplete="email"
                  />
                  <label htmlFor="invite-role">Invitation role</label>
                  <select
                    id="invite-role"
                    value={inviteRole}
                    onChange={(event) =>
                      setInviteRole(event.target.value as MemberRole)
                    }
                  >
                    <option value="VIEWER">Viewer</option>
                    <option value="EDITOR">Editor</option>
                  </select>
                </fieldset>
                <button
                  className="primary"
                  disabled={busy || blocked}
                  type="submit"
                >
                  {busy ? 'Updating members…' : 'Invite member'}
                </button>
              </form>
            )}
          </>
        )
      )}
    </section>
  )
}
