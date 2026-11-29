// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { beginLogin, getProfile } from './lib/auth'
vi.mock('./pages/CalendarWorkspace', () => ({
  default: () => <div>Calendar workspace</div>,
}))
vi.mock('./lib/auth', () => ({ beginLogin: vi.fn(), getProfile: vi.fn() }))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
})
const profile = {
  first_name: 'Alex',
  last_name: 'Lee',
  email: 'alex@example.com',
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
it('loads the profile using callback credentials', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  render(<App initialAuth={{ accessToken: 'test', message: '' }} />)
  expect(screen.getByRole('status').textContent).toBe('Loading your profile…')
  expect(await screen.findByText('Signed in as Alex.')).toBeTruthy()
  expect(screen.getByText('alex@example.com')).toBeTruthy()
  expect(screen.getByText('Calendar workspace')).toBeTruthy()
  expect(getProfile).toHaveBeenCalledWith('test', expect.any(AbortSignal))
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
it('shows callback errors without requesting a profile', () => {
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
