// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import LeaveCalendar from './LeaveCalendar'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})
function mount(disabled = false) {
  const callbacks = {
    onLeft: vi.fn(),
    onBusyChange: vi.fn(),
    onSessionExpired: vi.fn(),
  }
  render(
    <LeaveCalendar
      accessToken="token"
      calendarId="shared"
      name="Family"
      disabled={disabled}
      {...callbacks}
    />,
  )
  return callbacks
}
it('requires confirmation and refreshes calendars only after successful self-removal', async () => {
  const fetcher = vi.fn(async () => new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  const callbacks = mount()
  await userEvent.click(screen.getByRole('button', { name: 'Leave calendar' }))
  expect(fetcher).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Keep membership' }))
  expect(fetcher).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Leave calendar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm leave' }))
  expect(callbacks.onLeft).toHaveBeenCalledOnce()
  const [url, options] = (
    fetcher.mock.calls as unknown as [string, RequestInit][]
  )[0]
  expect(url).toBe('/api/v1/calendars/shared/members/me')
  expect(options.method).toBe('DELETE')
  expect(new Headers(options.headers).get('Authorization')).toBe('Bearer token')
})
it.each([401, 403, 404, 503])(
  'retains membership in the UI after HTTP %s and reports expired sessions',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response('{}', { status })),
    )
    const callbacks = mount()
    await userEvent.click(
      screen.getByRole('button', { name: 'Leave calendar' }),
    )
    await userEvent.click(screen.getByRole('button', { name: 'Confirm leave' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(callbacks.onLeft).not.toHaveBeenCalled()
    expect(callbacks.onSessionExpired).toHaveBeenCalledTimes(
      status === 401 ? 1 : 0,
    )
  },
)
it('cannot leave while an editor or another action is active', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  mount(true)
  await userEvent.click(screen.getByRole('button', { name: 'Leave calendar' }))
  expect(fetcher).not.toHaveBeenCalled()
  expect(screen.queryByRole('button', { name: 'Confirm leave' })).toBeNull()
})
