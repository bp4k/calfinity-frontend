import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient, ApiError } from './api/client'
import { endSession, startSession, sessionAccessToken } from './session'

afterEach(async () => {
  await endSession()
  vi.unstubAllGlobals()
})
const next = () => ({
  accessToken: 'rotated',
  refreshToken: 'refresh-2',
  expiresAt: Date.now() + 300_000,
})
const client = createApiClient()
function response(status = 200) {
  return new Response('{}', {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

it('deduplicates refresh across concurrent reads and mutations, retaining the initial caller token', async () => {
  const renew = vi.fn(async () => next())
  startSession(
    {
      accessToken: 'initial',
      refreshToken: 'refresh-1',
      expiresAt: Date.now(),
    },
    renew,
  )
  const fetcher = vi.fn(async () => response())
  vi.stubGlobal('fetch', fetcher)
  await Promise.all([
    client.request('calendars', { accessToken: 'initial' }),
    client.request('events', {
      method: 'POST',
      accessToken: 'initial',
      json: {},
    }),
  ])
  expect(renew).toHaveBeenCalledExactlyOnceWith('refresh-1')
  expect(fetcher).toHaveBeenCalledTimes(2)
  for (const call of fetcher.mock.calls as unknown as [string, RequestInit][]) {
    expect(new Headers(call[1].headers).get('Authorization')).toBe(
      'Bearer rotated',
    )
  }
  expect(await sessionAccessToken('initial')).toBe('rotated')
  expect(await endSession()).toBe('refresh-2')
})

it('recovers a rejected read once and never replays a mutation', async () => {
  const renew = vi.fn(async () => next())
  startSession({ accessToken: 'initial', refreshToken: 'refresh-1' }, renew)
  const headers: (string | null)[] = []
  const fetcher = vi.fn(async (_url: unknown, init: RequestInit) => {
    headers.push(new Headers(init.headers).get('Authorization'))
    return response(headers.length === 1 ? 401 : 200)
  })
  vi.stubGlobal('fetch', fetcher)
  await client.request('me', { accessToken: 'initial' })
  expect(headers).toEqual(['Bearer initial', 'Bearer rotated'])
  fetcher.mockImplementation(async () => response(401))
  await expect(
    client.request('events', {
      method: 'POST',
      accessToken: 'initial',
      json: {},
    }),
  ).rejects.toMatchObject({ status: 401 })
  expect(fetcher).toHaveBeenCalledTimes(3)
  expect(renew).toHaveBeenCalledOnce()
})

it('blocks requests after an invalid refresh grant and allows a fresh sign-in', async () => {
  const renew = vi.fn(async () => {
    throw new ApiError(401, 'Unauthorized', {})
  })
  startSession(
    { accessToken: 'initial', refreshToken: 'expired', expiresAt: 0 },
    renew,
  )
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await expect(
    client.request('events', { method: 'POST', accessToken: 'initial' }),
  ).rejects.toMatchObject({ status: 401 })
  await expect(
    client.request('me', { accessToken: 'initial' }),
  ).rejects.toMatchObject({ status: 401 })
  expect(fetcher).not.toHaveBeenCalled()
  expect(renew).toHaveBeenCalledOnce()
  startSession({ accessToken: 'new-login' }, renew)
  expect(await sessionAccessToken('new-login')).toBe('new-login')
})

it('preserves the session on provider outages and refreshes on a later user request', async () => {
  const renew = vi
    .fn()
    .mockRejectedValueOnce(new ApiError(503, 'Unavailable', {}))
    .mockResolvedValueOnce(next())
  startSession(
    { accessToken: 'initial', refreshToken: 'refresh-1', expiresAt: 0 },
    renew,
  )
  await expect(sessionAccessToken('initial')).rejects.toMatchObject({
    status: 503,
  })
  expect(await sessionAccessToken('initial')).toBe('rotated')
})

it('does not resurrect a signed-out session and revokes the latest token when rotation finishes late', async () => {
  let finish!: (value: ReturnType<typeof next>) => void
  startSession(
    { accessToken: 'initial', refreshToken: 'refresh-1', expiresAt: 0 },
    () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  )
  const request = client.request('events', {
    method: 'POST',
    accessToken: 'initial',
  })
  const rejected = expect(request).rejects.toMatchObject({ status: 401 })
  const revoked = endSession()
  finish(next())
  await rejected
  expect(await revoked).toBe('refresh-2')
})

it('does not send a canceled mutation after waiting for rotation', async () => {
  const controller = new AbortController()
  startSession(
    { accessToken: 'initial', refreshToken: 'refresh-1', expiresAt: 0 },
    async () => {
      controller.abort()
      return next()
    },
  )
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  await expect(
    client.request('events', {
      method: 'POST',
      accessToken: 'initial',
      signal: controller.signal,
    }),
  ).rejects.toMatchObject({ name: 'AbortError' })
  expect(fetcher).not.toHaveBeenCalled()
})
