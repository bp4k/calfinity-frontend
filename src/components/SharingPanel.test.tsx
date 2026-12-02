// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import SharingPanel from './SharingPanel'
import type { CalendarRole } from '../lib/api/calendars'
const owner = {
  userId: 'owner-1',
  email: 'owner@example.com',
  role: 'OWNER',
  status: 'ACTIVE',
  joinedAt: '2026-11-30T00:00:00Z',
}
const member = {
  ...owner,
  userId: 'member-1',
  email: 'member@example.com',
  role: 'VIEWER',
}
const pending = {
  ...member,
  userId: 'invitee-1',
  email: 'invitee@example.com',
  status: 'PENDING',
}
const fetcher = vi.fn()
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount(role: CalendarRole = 'OWNER', calendarId = 'calendar-1') {
  const onSessionExpired = vi.fn(),
    onRefreshCalendars = vi.fn()
  return {
    ...render(
      <SharingPanel
        accessToken="token"
        calendarId={calendarId}
        role={role}
        onSessionExpired={onSessionExpired}
        onRefreshCalendars={onRefreshCalendars}
      />,
    ),
    onSessionExpired,
    onRefreshCalendars,
  }
}
beforeEach(() => vi.stubGlobal('fetch', fetcher))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
it('loads backend roles/statuses and never offers owner mutation controls', async () => {
  fetcher.mockResolvedValue(json([owner, member, pending]))
  mount()
  expect(screen.getByText('Loading members…')).toBeTruthy()
  await screen.findByText('owner@example.com')
  expect(screen.getByText('viewer · Pending invitation')).toBeTruthy()
  expect(screen.queryByLabelText('Role for owner@example.com')).toBeNull()
  expect(
    screen.queryByRole('button', { name: /Remove member owner@example.com/ }),
  ).toBeNull()
  expect(screen.queryByRole('option', { name: 'Owner' })).toBeNull()
})

it('uses a clear fallback when directory email is unavailable and keeps internal IDs out of the list', async () => {
  fetcher.mockResolvedValue(json([{ ...owner, email: null }]))
  mount()
  expect(await screen.findByText('Email unavailable')).toBeTruthy()
  expect(screen.queryByText('owner-1')).toBeNull()
})
it('allows editors to view members without mutation controls and skips viewer requests', async () => {
  fetcher.mockResolvedValue(json([owner, member]))
  const view = mount('EDITOR')
  await screen.findByText('owner@example.com')
  expect(screen.queryByRole('form', { name: 'Invite member' })).toBeNull()
  expect(screen.queryByRole('combobox')).toBeNull()
  expect(screen.queryByRole('button', { name: /Remove member/ })).toBeNull()
  view.unmount()
  mount('VIEWER')
  expect(fetcher).toHaveBeenCalledOnce()
})
it('invites by email with an explicit role and keeps the result pending', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner]))
    .mockResolvedValueOnce(json({ ...pending, email: null }, 201))
  mount()
  await screen.findByText('No other members yet.')
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'person@example.com',
  )
  await userEvent.selectOptions(
    screen.getByLabelText('Invitation role'),
    'EDITOR',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Invite member' }))
  expect(await screen.findByRole('status')).toBeTruthy()
  expect(screen.getByText('person@example.com')).toBeTruthy()
  expect(screen.getByText('viewer · Pending invitation')).toBeTruthy()
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    email: 'person@example.com',
    role: 'EDITOR',
  })
  expect(
    (screen.getByLabelText('Email address') as HTMLInputElement).value,
  ).toBe('')
})
it('updates pending roles from the response, confirms revocation, and preserves the owner', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner, pending]))
    .mockResolvedValueOnce(json({ ...pending, email: null, role: 'EDITOR' }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  mount()
  await screen.findByText('invitee@example.com', { selector: 'strong' })
  await userEvent.selectOptions(
    screen.getByLabelText('Role for invitee@example.com'),
    'EDITOR',
  )
  await screen.findByText('Member role updated.')
  expect(
    (screen.getByLabelText('Role for invitee@example.com') as HTMLSelectElement)
      .value,
  ).toBe('EDITOR')
  await userEvent.click(
    screen.getByRole('button', {
      name: 'Revoke invitation invitee@example.com',
    }),
  )
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Keep member' }))
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(
    screen.getByRole('button', {
      name: 'Revoke invitation invitee@example.com',
    }),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Confirm removal' }))
  await screen.findByText('Member removed or invitation revoked.')
  expect(screen.queryByText('invitee@example.com')).toBeNull()
  expect(screen.getByText('owner@example.com')).toBeTruthy()
  expect(fetcher.mock.calls[2][0]).toBe(
    '/api/v1/calendars/calendar-1/members/invitee-1',
  )
})
it('removes an active member only after confirmation', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner, member]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  mount()
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Remove member member@example.com',
    }),
  )
  expect(fetcher).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Confirm removal' }))
  await screen.findByText('No other members yet.')
})
it('retries list failures and does not allow invitations before a successful list', async () => {
  fetcher
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(json([owner]))
  mount()
  await screen.findByRole('alert')
  expect(screen.queryByRole('form')).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'Retry loading members' }),
  )
  await screen.findByText('owner@example.com')
})
it.each([400, 404, 409])(
  'preserves invitation input and gives HTTP %s feedback',
  async (status) => {
    fetcher
      .mockResolvedValueOnce(json([owner]))
      .mockResolvedValueOnce(json({}, status))
    mount()
    await screen.findByText('owner@example.com')
    await userEvent.type(
      screen.getByLabelText('Email address'),
      'person@example.com',
    )
    await userEvent.click(screen.getByRole('button', { name: 'Invite member' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(
      status === 409
        ? 'already a member'
        : status === 404
          ? 'calendar or email'
          : 'valid email',
    )
    expect(
      (screen.getByLabelText('Email address') as HTMLInputElement).value,
    ).toBe('person@example.com')
    expect(fetcher).toHaveBeenCalledTimes(2)
  },
)
it.each([403, 404])(
  'blocks actions after role-change HTTP %s and offers calendar refresh',
  async (status) => {
    fetcher
      .mockResolvedValueOnce(json([owner, member]))
      .mockResolvedValueOnce(json({}, status))
    const view = mount()
    await screen.findByText('member@example.com', { selector: 'strong' })
    await userEvent.selectOptions(
      screen.getByLabelText('Role for member@example.com'),
      'EDITOR',
    )
    await screen.findByRole('alert')
    expect(
      (
        screen.getByLabelText(
          'Role for member@example.com',
        ) as HTMLSelectElement
      ).disabled,
    ).toBe(true)
    expect(
      (
        screen.getByRole('button', {
          name: 'Reload members',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh calendars' }),
    )
    expect(view.onRefreshCalendars).toHaveBeenCalledOnce()
  },
)
it('reports session expiry to the workspace and blocks all mutations', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner, member]))
    .mockResolvedValueOnce(json({}, 401))
  const view = mount()
  await screen.findByText('member@example.com', { selector: 'strong' })
  await userEvent.selectOptions(
    screen.getByLabelText('Role for member@example.com'),
    'EDITOR',
  )
  await screen.findByRole('alert')
  expect(view.onSessionExpired).toHaveBeenCalledOnce()
  expect(
    (screen.getByRole('button', { name: 'Invite member' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
})
it('prevents duplicate invitations and aborts a pending mutation on unmount', async () => {
  let finish!: (response: Response) => void
  fetcher.mockResolvedValueOnce(json([owner])).mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  const view = mount()
  await screen.findByText('owner@example.com')
  await userEvent.type(
    screen.getByLabelText('Email address'),
    'person@example.com',
  )
  await userEvent.dblClick(
    screen.getByRole('button', { name: 'Invite member' }),
  )
  expect(fetcher).toHaveBeenCalledTimes(2)
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => finish(json(pending, 201)))
})
it('aborts the list on unmount and ignores a late response', async () => {
  let finish!: (response: Response) => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  const view = mount()
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => finish(json([owner])))
})
