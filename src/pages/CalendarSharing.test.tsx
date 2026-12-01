// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import CalendarWorkspace from './CalendarWorkspace'
vi.mock('../calendar/CalendarWorkspace', () => ({
  default: () => <div>Calendar display</div>,
}))
const owner = {
  id: 'one',
  name: 'Personal',
  color: '#4285F4',
  type: 'PERSONAL',
  currentUserRole: 'OWNER',
}
const editor = {
  ...owner,
  id: 'two',
  name: 'Team',
  type: 'GROUP',
  currentUserRole: 'EDITOR',
}
const viewer = {
  ...editor,
  id: 'three',
  name: 'Read only',
  currentUserRole: 'VIEWER',
}
const member = {
  userId: 'owner-user',
  role: 'OWNER',
  status: 'ACTIVE',
  joinedAt: '2026-11-30T00:00:00Z',
}
function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
it('opens sharing only on request, makes editor access read-only, and hides it from viewers', async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async (url: string) =>
      json(url.endsWith('/members') ? [member] : [owner, editor, viewer]),
    )
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await screen.findByRole('button', { name: 'Manage sharing' })
  expect(fetcher).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Manage sharing' }))
  await screen.findByText('owner-user')
  expect(screen.getByRole('form', { name: 'Invite member' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: /Team.*Group/ }))
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
  await userEvent.click(screen.getByRole('button', { name: 'View members' }))
  await screen.findByText('owner-user')
  expect(screen.queryByRole('form', { name: 'Invite member' })).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: /Read only.*Group/ }),
  )
  expect(screen.queryByRole('button', { name: 'View members' })).toBeNull()
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
})
it('passes member session expiry to the workspace sign-in recovery', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(json([owner]))
      .mockResolvedValueOnce(json({}, 401)),
  )
  const onLogin = vi.fn()
  render(<CalendarWorkspace accessToken="token" onLogin={onLogin} />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Manage sharing' }),
  )
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sign in again' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  expect(
    (screen.getByRole('button', { name: 'New calendar' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
})
it('aborts the old member request and keeps late results out of a newly selected calendar', async () => {
  let finish!: (response: Response) => void
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([owner, editor]))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Manage sharing' }),
  )
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  await userEvent.click(screen.getByRole('button', { name: /Team.*Group/ }))
  expect(signal.aborted).toBe(true)
  await act(async () => finish(json([member])))
  expect(screen.queryByText('owner-user')).toBeNull()
  expect(
    screen
      .getByRole('button', { name: 'View members' })
      .getAttribute('aria-expanded'),
  ).toBe('false')
})
