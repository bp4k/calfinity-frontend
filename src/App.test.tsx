// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { beginLogin, getProfile } from './lib/auth'
import { api } from './lib/api'
vi.mock('./pages/CalendarWorkspace', () => ({
  default: () => (
    <div>
      Calendar workspace
      <input aria-label="Event draft" defaultValue="" />
    </div>
  ),
}))
vi.mock('./lib/auth', () => ({ beginLogin: vi.fn(), getProfile: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
const profile = {
  first_name: 'Alex',
  last_name: 'Lee',
  email: 'alex@example.com',
}
async function chooseAccountAction(name: string) {
  await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
  await userEvent.click(screen.getByRole('menuitem', { name }))
}
it('starts login from the welcome page', async () => {
  render(<App initialAuth={{ accessToken: null, message: '' }} />)
  await userEvent.click(
    screen.getByRole('button', { name: 'Sign in to Calfinity' }),
  )
  expect(beginLogin).toHaveBeenCalledOnce()
  expect(
    screen.getByText('Sign in to manage your personal and shared calendars.'),
  ).toBeTruthy()
  expect(screen.queryByText('Calendar workspace')).toBeNull()
})
it('BB-01 opens the workspace after a successful sign-in callback', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  render(<App initialAuth={{ accessToken: 'test', message: '' }} />)
  expect(screen.getByRole('status').textContent).toBe('Loading your profile…')
  expect(await screen.findByText('Calendar workspace')).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Account menu' }))
  expect(screen.getByText('Hi, Alex!')).toBeTruthy()
  expect(screen.getByText('alex@example.com')).toBeTruthy()
  expect(
    screen.getAllByRole('menuitem').map((item) => item.textContent),
  ).toEqual(['Local settings', 'Connect a calendar app', 'Sign out'])
  expect(getProfile).toHaveBeenCalledWith('test', expect.any(AbortSignal))
})
it('saves the theme and animation settings in this browser only', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
  render(<App initialAuth={{ accessToken: 'test', message: '' }} />)
  await screen.findByText('Calendar workspace')
  await chooseAccountAction('Local settings')
  expect(
    (screen.getByRole('radio', { name: /System/ }) as HTMLInputElement).checked,
  ).toBe(true)
  await userEvent.click(screen.getByRole('radio', { name: /Dark/ }))
  await userEvent.click(screen.getByLabelText('Disable animations'))
  expect(document.documentElement.dataset.theme).toBe('dark')
  expect(document.documentElement.dataset.motion).toBe('reduced')
  expect(JSON.parse(stored.get('calfinity.local-settings')!)).toEqual({
    theme: 'dark',
    reduceMotion: true,
  })
  await userEvent.click(screen.getByRole('radio', { name: /System/ }))
  expect(document.documentElement.dataset.theme).toBeUndefined()
  await userEvent.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(fetcher).not.toHaveBeenCalled()
})
it('shows profile failures and lets the user start login again', async () => {
  vi.mocked(getProfile).mockRejectedValue(new Error('Failed'))
  render(<App initialAuth={{ accessToken: 'test', message: '' }} />)
  expect(await screen.findByRole('alert')).toBeTruthy()
  await userEvent.click(
    screen.getByRole('button', { name: 'Sign in to Calfinity' }),
  )
  expect(beginLogin).toHaveBeenCalledOnce()
})
it('aborts the profile request on unmount', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  const view = render(
    <App initialAuth={{ accessToken: 'test', message: '' }} />,
  )
  await waitFor(() => expect(getProfile).toHaveBeenCalled())
  const signal = vi.mocked(getProfile).mock.calls[0][1]
  view.unmount()
  expect(signal.aborted).toBe(true)
})
it('BB-02 shows a failed sign-in callback without exposing the workspace', () => {
  render(
    <App
      initialAuth={{
        accessToken: null,
        message: 'Login could not be completed.',
      }}
    />,
  )
  expect(screen.getByRole('alert').textContent).toBe(
    'Login could not be completed.',
  )
  expect(getProfile).not.toHaveBeenCalled()
  expect(screen.queryByText('Calendar workspace')).toBeNull()
})
it('shows login storage failures', async () => {
  vi.mocked(beginLogin).mockImplementation(() => {
    throw new Error('Blocked')
  })
  render(<App initialAuth={{ accessToken: null, message: '' }} />)
  await userEvent.click(
    screen.getByRole('button', { name: 'Sign in to Calfinity' }),
  )
  expect(screen.getByRole('alert').textContent).toContain(
    'Unable to start login',
  )
})

it('can cancel sign-out, then clears the workspace and revokes refresh credentials', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  render(
    <App
      initialAuth={{
        accessToken: 'test',
        refreshToken: 'refresh-secret',
        message: '',
      }}
    />,
  )
  await screen.findByText('Calendar workspace')
  await chooseAccountAction('Sign out')
  expect(screen.getByRole('dialog', { name: 'Sign out' })).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Stay signed in' }))
  expect(screen.queryByRole('dialog')).toBeNull()
  expect(screen.getByText('Calendar workspace')).toBeTruthy()
  expect(fetcher).not.toHaveBeenCalled()
  await chooseAccountAction('Sign out')
  await userEvent.click(
    screen.getByRole('button', { name: 'Confirm sign out' }),
  )
  expect(await screen.findByText('Signed out.')).toBeTruthy()
  expect(screen.queryByText('Calendar workspace')).toBeNull()
  expect(fetcher.mock.calls[0][0]).toBe('/api/v1/session/logout')
  expect(JSON.parse(fetcher.mock.calls[0][1].body)).toEqual({
    refresh_token: 'refresh-secret',
  })
  expect(fetcher.mock.calls[0][1].headers.has('Authorization')).toBe(false)
})

it('keeps the user signed out locally when server revocation fails', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Offline')))
  render(
    <App
      initialAuth={{
        accessToken: 'test',
        refreshToken: 'refresh-secret',
        message: '',
      }}
    />,
  )
  await screen.findByText('Calendar workspace')
  await chooseAccountAction('Sign out')
  await userEvent.click(
    screen.getByRole('button', { name: 'Confirm sign out' }),
  )
  expect((await screen.findByRole('alert')).textContent).toContain(
    'Signed out locally.',
  )
  expect(screen.queryByText('Calendar workspace')).toBeNull()
  expect(
    screen.getByRole('button', { name: 'Sign in to Calfinity' }),
  ).toBeTruthy()
})

it('preserves an open draft during refresh and revokes the rotated token on sign-out', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'rotated',
          refresh_token: 'rotated-refresh',
          token_type: 'Bearer',
          expires_in: 300,
        }),
        { headers: { 'Content-Type': 'application/json' } },
      ),
    )
    .mockResolvedValueOnce(
      new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  render(
    <App
      initialAuth={{
        accessToken: 'test',
        refreshToken: 'refresh-secret',
        expiresAt: 0,
        message: '',
      }}
    />,
  )
  await screen.findByText('Calendar workspace')
  await userEvent.type(screen.getByLabelText('Event draft'), 'Unsaved event')
  await api.request('events', { accessToken: 'test' })
  expect((screen.getByLabelText('Event draft') as HTMLInputElement).value).toBe(
    'Unsaved event',
  )
  expect(fetcher.mock.calls[1][1].headers.get('Authorization')).toBe(
    'Bearer rotated',
  )
  await chooseAccountAction('Sign out')
  await userEvent.click(
    screen.getByRole('button', { name: 'Confirm sign out' }),
  )
  await waitFor(() => expect(fetcher).toHaveBeenCalledTimes(3))
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({
    refresh_token: 'rotated-refresh',
  })
})
