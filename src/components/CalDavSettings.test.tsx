// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CalDavSettings from './CalDavSettings'

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount(disabled = false) {
  const onSessionExpired = vi.fn()
  return {
    ...render(
      <CalDavSettings
        accessToken="browser-token"
        disabled={disabled}
        onSessionExpired={onSessionExpired}
      />,
    ),
    onSessionExpired,
  }
}
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('loads on demand, generates credentials once, and revokes without putting passwords in URLs', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(
      json(
        {
          id: 'device-id',
          createdAt: '2026-12-01T00:00:00Z',
          password: 'device-password',
          serverPath: '/caldav/',
        },
        201,
      ),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  mount()
  expect(fetcher).not.toHaveBeenCalled()
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  fireEvent.click(
    await screen.findByRole('button', { name: 'Generate app password' }),
  )
  const secret = await screen.findByLabelText<HTMLInputElement>(
    'CalDAV app password',
  )
  expect(secret.value).toBe('device-password')
  expect(screen.getByLabelText<HTMLInputElement>('CalDAV username').value).toBe(
    'device-id',
  )
  expect(
    new URL(screen.getByLabelText<HTMLInputElement>('CalDAV server').value)
      .pathname,
  ).toBe('/caldav/')
  expect(fetcher.mock.calls[1][0]).toBe('/api/v1/caldav-credentials')
  expect(fetcher.mock.calls[1][1].headers.get('Authorization')).toBe(
    'Bearer browser-token',
  )
  expect(fetcher.mock.calls[1][1].method).toBe('POST')
  fireEvent.click(
    screen.getByRole('button', { name: 'Revoke app password device-id' }),
  )
  await vi.waitFor(() =>
    expect(screen.queryByLabelText('CalDAV app password')).toBeNull(),
  )
  expect(fetcher.mock.calls[2][0]).toBe('/api/v1/caldav-credentials/device-id')
  expect(fetcher.mock.calls[2][1].method).toBe('DELETE')
  expect(
    fetcher.mock.calls.every(
      ([url]) => !url.includes('password') && !url.includes('browser-token'),
    ),
  ).toBe(true)
})

it('hides the one-time password when the panel closes and never retrieves it again', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(
      json(
        { id: 'one', password: 'secret', createdAt: '2026-12-01T00:00:00Z' },
        201,
      ),
    )
  vi.stubGlobal('fetch', fetcher)
  mount()
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  fireEvent.click(
    await screen.findByRole('button', { name: 'Generate app password' }),
  )
  await screen.findByLabelText('CalDAV app password')
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  expect(screen.queryByLabelText('CalDAV app password')).toBeNull()
  expect(fetcher).toHaveBeenCalledTimes(2)
})

it('recovers from failed loading and propagates session expiry', async () => {
  const fetcher = vi
    .fn()
    .mockRejectedValueOnce(new TypeError('Offline'))
    .mockResolvedValueOnce(json({}, 401))
  vi.stubGlobal('fetch', fetcher)
  const view = mount()
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(
    screen.queryByRole('button', { name: 'Generate app password' }),
  ).toBeNull()
  fireEvent.click(screen.getByRole('button', { name: 'Refresh CalDAV access' }))
  await vi.waitFor(() => expect(view.onSessionExpired).toHaveBeenCalledOnce())
})

it('blocks duplicate submissions and ignores a late response after unmount', async () => {
  let finish!: (response: Response) => void
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finish = resolve
        }),
    )
  vi.stubGlobal('fetch', fetcher)
  const view = mount()
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  const button = await screen.findByRole('button', {
    name: 'Generate app password',
  })
  fireEvent.click(button)
  fireEvent.click(button)
  expect(fetcher).toHaveBeenCalledTimes(2)
  const signal = fetcher.mock.calls[1][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => finish(json({ id: 'one', password: 'secret' }, 201)))
})

it('does not allow access changes after session expiry', () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  mount(true)
  fireEvent.click(
    screen.getByRole('button', { name: 'Connect a calendar app' }),
  )
  expect(fetcher).not.toHaveBeenCalled()
})
