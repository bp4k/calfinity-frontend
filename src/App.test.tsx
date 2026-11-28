// @vitest-environment jsdom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import App from './App'
import { ApiError } from './lib/api'
import { beginLogin, clearSession, getProfile } from './lib/auth'
vi.mock('./lib/auth', () => ({
  beginLogin: vi.fn(),
  clearSession: vi.fn(),
  getProfile: vi.fn(),
}))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.useRealTimers()
})
const session = () => ({ accessToken: 'test', expiresAt: Date.now() + 60000 })
const profile = {
  first_name: 'Alex',
  last_name: 'Lee',
  email: 'alex@example.com',
}
it('starts login from the welcome page', async () => {
  render(<App initialAuth={{ session: null, message: '' }} />)
  await userEvent.click(
    screen.getByRole('button', { name: /Sign in to Calfinity/ }),
  )
  expect(beginLogin).toHaveBeenCalledOnce()
})
it('shows the authenticated profile and signs out locally', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  render(<App initialAuth={{ session: session(), message: '' }} />)
  expect(await screen.findByText('Welcome, Alex.')).toBeTruthy()
  expect(screen.getByText('Signed in as alex@example.com')).toBeTruthy()
  await userEvent.click(
    screen.getByRole('button', { name: 'Sign out of Calfinity' }),
  )
  expect(clearSession).toHaveBeenCalled()
  expect(
    screen.getByRole('button', { name: /Sign in to Calfinity/ }),
  ).toBeTruthy()
})
it('clears a rejected session on HTTP 401', async () => {
  vi.mocked(getProfile).mockRejectedValue(
    new ApiError(401, 'Unauthorized', undefined),
  )
  render(<App initialAuth={{ session: session(), message: '' }} />)
  expect(
    await screen.findByText('Your session expired. Please sign in again.'),
  ).toBeTruthy()
  expect(clearSession).toHaveBeenCalled()
})
it('allows retry after a temporary profile failure', async () => {
  vi.mocked(getProfile)
    .mockRejectedValueOnce(new TypeError('Network'))
    .mockResolvedValueOnce(profile)
  render(<App initialAuth={{ session: session(), message: '' }} />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Try again' }),
  )
  expect(await screen.findByText('Welcome, Alex.')).toBeTruthy()
})
it('aborts the profile request on unmount', async () => {
  vi.mocked(getProfile).mockResolvedValue(profile)
  const view = render(<App initialAuth={{ session: session(), message: '' }} />)
  await waitFor(() => expect(getProfile).toHaveBeenCalled())
  const signal = vi.mocked(getProfile).mock.calls[0][1]
  view.unmount()
  expect(signal.aborted).toBe(true)
})

it('expires an active session and removes the authenticated workspace', async () => {
  vi.useFakeTimers()
  vi.mocked(getProfile).mockResolvedValue(profile)
  render(
    <App
      initialAuth={{
        session: { accessToken: 'test', expiresAt: Date.now() + 1000 },
        message: '',
      }}
    />,
  )
  await act(async () => {
    await Promise.resolve()
  })
  expect(screen.getByText('Welcome, Alex.')).toBeTruthy()
  await act(async () => {
    await vi.advanceTimersByTimeAsync(1000)
  })
  expect(
    screen.getByText('Your session expired. Please sign in again.'),
  ).toBeTruthy()
  expect(screen.queryByText('Welcome, Alex.')).toBeNull()
  expect(clearSession).toHaveBeenCalled()
})
it('shows a helpful error if login cannot access browser storage', async () => {
  vi.mocked(beginLogin).mockImplementation(() => {
    throw new Error('Blocked')
  })
  render(<App initialAuth={{ session: null, message: '' }} />)
  await userEvent.click(
    screen.getByRole('button', { name: /Sign in to Calfinity/ }),
  )
  expect(screen.getByRole('status').textContent).toContain(
    'Unable to start login',
  )
})
