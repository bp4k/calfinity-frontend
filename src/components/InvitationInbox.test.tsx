// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import InvitationInbox from './InvitationInbox'

const invitation = {
  calendarId: 'calendar-1',
  calendarName: 'Family',
  role: 'VIEWER',
  createdAt: '2026-12-01T00:00:00Z',
}
const fetcher = vi.fn()
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount(disabled = false) {
  const callbacks = {
    onAccepted: vi.fn(),
    onSessionExpired: vi.fn(),
    onBusyChange: vi.fn(),
  }
  return {
    ...render(
      <InvitationInbox
        accessToken="token"
        disabled={disabled}
        {...callbacks}
      />,
    ),
    ...callbacks,
  }
}
async function open() {
  await userEvent.click(screen.getByRole('button', { name: 'Invitations' }))
}
beforeEach(() => vi.stubGlobal('fetch', fetcher))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('loads pending invitations only on request, handles empty results and explicit refresh', async () => {
  fetcher
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json([invitation]))
  mount()
  expect(fetcher).not.toHaveBeenCalled()
  await open()
  expect(await screen.findByText('No pending invitations.')).toBeTruthy()
  const [url, options] = fetcher.mock.calls[0]
  expect(url).toBe('/api/v1/invitations')
  expect(options.headers.get('Authorization')).toBe('Bearer token')
  await userEvent.click(
    screen.getByRole('button', { name: 'Refresh invitations' }),
  )
  expect(await screen.findByText('Family - viewer')).toBeTruthy()
})

it('declines only after confirmation, removes the invitation, and does not grant calendar access', async () => {
  fetcher
    .mockResolvedValueOnce(json([invitation]))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  const view = mount()
  await open()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Decline invitation to Family' }),
  )
  expect(fetcher).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Keep invitation' }))
  expect(screen.queryByRole('button', { name: 'Confirm decline' })).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'Decline invitation to Family' }),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Confirm decline' }))
  expect(await screen.findByText('Declined invitation to Family.')).toBeTruthy()
  expect(screen.getByText('No pending invitations.')).toBeTruthy()
  expect(view.onAccepted).not.toHaveBeenCalled()
  expect(fetcher.mock.calls[1][0]).toBe(
    '/api/v1/calendars/calendar-1/members/me',
  )
  expect(fetcher.mock.calls[1][1].method).toBe('DELETE')
})

it('keeps the invitation when declining fails', async () => {
  fetcher
    .mockResolvedValueOnce(json([invitation]))
    .mockResolvedValueOnce(json({}, 503))
  mount()
  await open()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Decline invitation to Family' }),
  )
  await userEvent.click(screen.getByRole('button', { name: 'Confirm decline' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.getByText('Family - viewer')).toBeTruthy()
  expect(screen.queryByText('Declined invitation to Family.')).toBeNull()
})

it('clears a decline confirmation when the recipient accepts instead', async () => {
  fetcher
    .mockResolvedValueOnce(json([invitation]))
    .mockResolvedValueOnce(json({ status: 'ACTIVE' }))
  mount()
  await open()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Decline invitation to Family' }),
  )
  await userEvent.click(
    screen.getByRole('button', { name: 'Accept invitation to Family' }),
  )
  expect(await screen.findByText('Joined Family.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Confirm decline' })).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it.each(['VIEWER', 'EDITOR'])(
  'accepts an invitation as %s and refreshes calendars only after success',
  async (role) => {
    fetcher
      .mockResolvedValueOnce(json([{ ...invitation, role }]))
      .mockResolvedValueOnce(
        json({
          userId: 'me',
          role,
          status: 'ACTIVE',
          joinedAt: invitation.createdAt,
        }),
      )
    const view = mount()
    await open()
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Accept invitation to Family',
      }),
    )
    expect(await screen.findByText('Joined Family.')).toBeTruthy()
    expect(screen.getByText('No pending invitations.')).toBeTruthy()
    expect(view.onAccepted).toHaveBeenCalledOnce()
    const [url, options] = fetcher.mock.calls[1]
    expect(url).toBe('/api/v1/invitations/calendar-1/accept')
    expect(options.method).toBe('POST')
    expect(options.headers.get('Authorization')).toBe('Bearer token')
    expect(options.body).toBeUndefined()
    expect(view.onBusyChange.mock.calls).toEqual([
      [true],
      [false],
      [true],
      [false],
    ])
  },
)

it.each([403, 404, 503])(
  'keeps an unsuccessful invitation and allows refreshing after HTTP %s',
  async (status) => {
    fetcher
      .mockResolvedValueOnce(json([invitation]))
      .mockResolvedValueOnce(json({}, status))
      .mockResolvedValueOnce(json([]))
    const view = mount()
    await open()
    await userEvent.click(
      await screen.findByRole('button', {
        name: 'Accept invitation to Family',
      }),
    )
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.queryByText('Joined Family.')).toBeNull()
    expect(view.onAccepted).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledTimes(2)
    await userEvent.click(
      screen.getByRole('button', { name: 'Refresh invitations' }),
    )
    expect(await screen.findByText('No pending invitations.')).toBeTruthy()
  },
)

it('recovers from a failed load without showing an empty inbox as success', async () => {
  fetcher
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(json([]))
  mount()
  await open()
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(screen.queryByText('No pending invitations.')).toBeNull()
  expect(fetcher).toHaveBeenCalledOnce()
  await userEvent.click(
    screen.getByRole('button', { name: 'Refresh invitations' }),
  )
  expect(await screen.findByText('No pending invitations.')).toBeTruthy()
})

it.each([false, true])(
  'reports expired authentication during acceptance: %s',
  async (accepting) => {
    if (accepting) fetcher.mockResolvedValueOnce(json([invitation]))
    fetcher.mockResolvedValueOnce(json({}, 401))
    const view = mount()
    await open()
    if (accepting)
      await userEvent.click(
        await screen.findByRole('button', {
          name: 'Accept invitation to Family',
        }),
      )
    await waitFor(() => expect(view.onSessionExpired).toHaveBeenCalledOnce())
    expect(view.onAccepted).not.toHaveBeenCalled()
  },
)

it('prevents duplicate accepts, aborts on unmount and ignores late results', async () => {
  let resolve!: (result: Response) => void
  fetcher.mockResolvedValueOnce(json([invitation])).mockImplementationOnce(
    () =>
      new Promise<Response>((done) => {
        resolve = done
      }),
  )
  const view = mount()
  await open()
  const button = await screen.findByRole('button', {
    name: 'Accept invitation to Family',
  })
  await userEvent.dblClick(button)
  expect(fetcher).toHaveBeenCalledTimes(2)
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => resolve(json({ status: 'ACTIVE' })))
  expect(view.onAccepted).not.toHaveBeenCalled()
})

it('does not allow inbox actions while the workspace is disabled', async () => {
  mount(true)
  await open()
  expect(fetcher).not.toHaveBeenCalled()
})

it('does not report an inactive acceptance response as success', async () => {
  fetcher
    .mockResolvedValueOnce(json([invitation]))
    .mockResolvedValueOnce(json({ status: 'PENDING' }))
  const view = mount()
  await open()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Accept invitation to Family' }),
  )
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(view.onAccepted).not.toHaveBeenCalled()
})
