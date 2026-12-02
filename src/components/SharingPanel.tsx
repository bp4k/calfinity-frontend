import { useEffect, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Button,
  Caption1,
  Field,
  Input,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  MessageBarTitle,
  Persona,
  Spinner,
  Subtitle1,
} from '@fluentui/react-components'
import Icon from './Icons'
import { ChoiceDropdown, DangerButton, ErrorBar, NoticeBar } from './ui'
import type { ChoiceOption } from './ui'

const ROLE_OPTIONS: ChoiceOption[] = [
  { value: 'EDITOR', label: 'Editor' },
  { value: 'VIEWER', label: 'Viewer' },
]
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
          <Subtitle1 as="h4">People & access</Subtitle1>
          <Caption1 as="p" className="muted">
            {canManage
              ? 'Invite people and manage their access to this calendar.'
              : 'Only the calendar owner can invite people or change access.'}
          </Caption1>
        </div>
        <Button
          size="small"
          icon={<Icon name="refresh" size={14} />}
          disabled={loading || busy || blocked}
          onClick={reloadMembers}
        >
          Reload members
        </Button>
      </header>
      {error && (
        <ErrorBar
          actions={
            blocked ? (
              <Button onClick={onRefreshCalendars}>Refresh calendars</Button>
            ) : loadFailed ? (
              <Button onClick={reloadMembers}>Retry loading members</Button>
            ) : undefined
          }
        >
          {error.message}
        </ErrorBar>
      )}
      {notice && <NoticeBar>{notice}</NoticeBar>}
      {loading ? (
        <div role="status">
          <Spinner size="tiny" label="Loading members…" />
        </div>
      ) : (
        !loadFailed && (
          <>
            <ul className="member-list" aria-label="Calendar members">
              {members.map((member) => (
                <li key={member.userId}>
                  <Persona
                    className="member-identity"
                    size="medium"
                    name={member.email || 'Email unavailable'}
                    secondaryText={`${member.role.toLowerCase()} · ${
                      member.status === 'PENDING'
                        ? 'Pending invitation'
                        : 'Active'
                    }`}
                    avatar={{ color: 'colorful', 'aria-hidden': true }}
                  />
                  {canManage && member.role !== 'OWNER' && (
                    <div className="actions member-actions">
                      <ChoiceDropdown
                        className="member-role"
                        size="small"
                        aria-label={`Role for ${member.email || 'Email unavailable'}`}
                        disabled={busy || blocked}
                        value={member.role}
                        onValueChange={(value) => {
                          const nextRole = value as MemberRole
                          void mutate('change', (signal) =>
                            sharing.changeRole(member.userId, nextRole, signal),
                          )
                        }}
                        options={ROLE_OPTIONS}
                      />
                      <Button
                        size="small"
                        appearance="subtle"
                        className="danger-text"
                        icon={<Icon name="trash" size={14} />}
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
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
            {!members.some((member) => member.role !== 'OWNER') && (
              <Caption1 as="p" className="muted">
                No other members yet.
              </Caption1>
            )}
            {confirm && (
              <MessageBar
                intent="warning"
                layout="multiline"
                className="delete-confirm"
                aria-label="Confirm member removal"
              >
                <MessageBarBody>
                  <MessageBarTitle>
                    {confirm.status === 'PENDING'
                      ? 'Revoke invitation'
                      : 'Remove member'}
                    ?
                  </MessageBarTitle>
                  {confirm.email || 'This member'} will no longer have access or
                  a pending invitation to this calendar.
                </MessageBarBody>
                <MessageBarActions>
                  <DangerButton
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
                  </DangerButton>
                  <Button disabled={busy} onClick={() => setConfirm(null)}>
                    Keep member
                  </Button>
                </MessageBarActions>
              </MessageBar>
            )}
            {canManage && (
              <form
                onSubmit={invite}
                aria-label="Invite member"
                className="invite-form"
              >
                <Subtitle1 as="h4">Invite someone</Subtitle1>
                <Caption1 as="p" className="muted">
                  People must have signed in to Calfinity before they can be
                  invited. Invitations remain pending until the recipient
                  accepts.
                </Caption1>
                <fieldset
                  className="plain-fieldset invite-fields"
                  disabled={busy || blocked}
                >
                  <Field label="Email address">
                    <Input
                      id="invite-email"
                      required
                      type="email"
                      maxLength={254}
                      value={email}
                      onChange={(_, data) => setEmail(data.value)}
                      autoComplete="email"
                      contentBefore={<Icon name="people" size={14} />}
                    />
                  </Field>
                  <Field label="Invitation role">
                    <ChoiceDropdown
                      id="invite-role"
                      value={inviteRole}
                      onValueChange={(value) =>
                        setInviteRole(value as MemberRole)
                      }
                      options={[...ROLE_OPTIONS].reverse()}
                    />
                  </Field>
                </fieldset>
                <Button
                  appearance="primary"
                  disabled={busy || blocked}
                  type="submit"
                >
                  {busy ? 'Updating members…' : 'Invite member'}
                </Button>
              </form>
            )}
          </>
        )
      )}
    </section>
  )
}
