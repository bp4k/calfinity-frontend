// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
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
  email: 'owner@example.com',
  role: 'OWNER',
  status: 'ACTIVE',
  joinedAt: '2026-11-30T00:00:00Z',
}

// BB-12: a recipient with no calendars can accept and then view the shared calendar.
it.each(['VIEWER', 'EDITOR'])(
  'accepts a first invitation and refreshes the workspace as %s',
  async (role) => {
    let accepted = false
    const fetcher = vi.fn(async (url: string) => {
      if (url.endsWith('/invitations'))
        return json([
          {
            calendarId: editor.id,
            calendarName: editor.name,
            role,
            createdAt: member.joinedAt,
          },
        ])
      if (url.endsWith('/accept')) {
        accepted = true
        return json({ ...member, role, status: 'ACTIVE' })
      }
      return json(accepted ? [{ ...editor, currentUserRole: role }] : [])
    })
    vi.stubGlobal('fetch', fetcher)
    render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
    await screen.findByRole('button', { name: 'Create your first calendar' })
    await userEvent.click(screen.getByRole('button', { name: 'Invitations' }))
    await userEvent.click(
      await screen.findByRole('button', { name: 'Accept invitation to Team' }),
    )
    expect(await screen.findByRole('checkbox', { name: /^Team/ })).toBeTruthy()
    expect(screen.getByText('Calendar display')).toBeTruthy()
    expect(!!screen.queryByRole('button', { name: 'New event' })).toBe(
      role === 'EDITOR',
    )
    expect(
      fetcher.mock.calls.filter(([url]) => url.endsWith('/calendars')),
    ).toHaveLength(2)
  },
)

it('keeps the invitation inbox disabled while a new event draft is open', async () => {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(json([owner])))
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'New event' }),
  )
  // The inbox sits behind the open editor dialog, which Fluent marks aria-hidden.
  await waitFor(() =>
    expect(
      (
        screen.getByRole('button', {
          name: 'Invitations',
          hidden: true,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true),
  )
})

it('blocks new drafts during acceptance and provides sign-in recovery for an expired invitation request', async () => {
  let finish!: (response: Response) => void
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([owner]))
    .mockResolvedValueOnce(
      json([
        {
          calendarId: editor.id,
          calendarName: editor.name,
          role: 'VIEWER',
          createdAt: member.joinedAt,
        },
      ]),
    )
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
  vi.stubGlobal('fetch', fetcher)
  const onLogin = vi.fn()
  render(<CalendarWorkspace accessToken="token" onLogin={onLogin} />)
  await screen.findByRole('button', { name: 'New event' })
  await userEvent.click(screen.getByRole('button', { name: 'Invitations' }))
  await userEvent.click(
    await screen.findByRole('button', { name: 'Accept invitation to Team' }),
  )
  expect(
    (screen.getByRole('button', { name: 'New event' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  expect(
    (screen.getByRole('button', { name: 'New calendar' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  await act(async () => finish(json({}, 401)))
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sign in again' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  expect(
    (screen.getByRole('button', { name: 'Invitations' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
})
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
async function chooseCalendarAction(calendarName: string, action: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: `Options for ${calendarName}` }),
  )
  await userEvent.click(screen.getByRole('menuitem', { name: action }))
}
it('opens sharing in a dialog on request, makes editor access read-only, and hides it from viewers', async () => {
  const fetcher = vi
    .fn()
    .mockImplementation(async (url: string) =>
      json(url.endsWith('/members') ? [member] : [owner, editor, viewer]),
    )
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await screen.findByRole('button', { name: 'Options for Personal' })
  expect(fetcher).toHaveBeenCalledOnce()
  await chooseCalendarAction('Personal', 'Manage sharing')
  const dialog = screen.getByRole('dialog', { name: 'Sharing for Personal' })
  await within(dialog).findByText('owner@example.com')
  expect(
    within(dialog).getByRole('form', { name: 'Invite member' }),
  ).toBeTruthy()
  await userEvent.click(within(dialog).getByRole('button', { name: 'Done' }))
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
  await chooseCalendarAction('Team', 'View members')
  await screen.findByText('owner@example.com')
  expect(screen.queryByRole('form', { name: 'Invite member' })).toBeNull()
  await userEvent.keyboard('{Escape}')
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'Options for Read only' }),
  )
  expect(screen.queryByRole('menuitem', { name: 'View members' })).toBeNull()
  expect(screen.queryByRole('menuitem', { name: 'Manage sharing' })).toBeNull()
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
  await chooseCalendarAction('Personal', 'Manage sharing')
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sign in again' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  // The sidebar sits behind the open dialog, which Fluent marks aria-hidden.
  expect(
    (
      screen.getByRole('button', {
        name: 'New calendar',
        hidden: true,
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  expect(screen.queryByLabelText('Calendar sharing')).toBeNull()
})
it('aborts the old member request and keeps late results out of another calendar’s members', async () => {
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
    .mockImplementation(async () => json([]))
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await chooseCalendarAction('Personal', 'Manage sharing')
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(signal.aborted).toBe(true)
  await chooseCalendarAction('Team', 'View members')
  await act(async () => finish(json([member])))
  expect(screen.getByRole('dialog', { name: 'Sharing for Team' })).toBeTruthy()
  expect(screen.queryByText('owner@example.com')).toBeNull()
})
