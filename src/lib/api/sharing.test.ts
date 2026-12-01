import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { createSharingApi } from './sharing'
const member = {
  userId: 'member:1',
  role: 'VIEWER',
  status: 'PENDING',
  joinedAt: '2026-11-30T00:00:00Z',
}
afterEach(() => vi.unstubAllGlobals())
it('uses backend member IDs, bearer auth, configured paths, payloads, and abort signals', async () => {
  const fetcher = vi.fn().mockImplementation(async (_url, init) =>
    init.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(init.method ? member : [member]), {
          headers: { 'Content-Type': 'application/json' },
        }),
  )
  vi.stubGlobal('fetch', fetcher)
  const sharing = createSharingApi(
    createApiClient('https://api.example/api/v1'),
    'secret',
    'calendar:1',
  )
  const signal = new AbortController().signal
  expect(await sharing.list(signal)).toEqual([member])
  expect(
    await sharing.invite(' person@example.com ', 'VIEWER', signal),
  ).toEqual(member)
  await sharing.changeRole(member.userId, 'EDITOR', signal)
  expect(await sharing.remove(member.userId, signal)).toBeUndefined()
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    'https://api.example/api/v1/calendars/calendar%3A1/members',
    'https://api.example/api/v1/calendars/calendar%3A1/members',
    'https://api.example/api/v1/calendars/calendar%3A1/members/member%3A1',
    'https://api.example/api/v1/calendars/calendar%3A1/members/member%3A1',
  ])
  expect(fetcher.mock.calls.map(([, init]) => init.method)).toEqual([
    undefined,
    'POST',
    'PUT',
    'DELETE',
  ])
  for (const [, init] of fetcher.mock.calls) {
    expect(init.headers.get('Authorization')).toBe('Bearer secret')
    expect(init.signal).toBe(signal)
  }
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    email: 'person@example.com',
    role: 'VIEWER',
  })
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({ role: 'EDITOR' })
})
it.each([400, 401, 403, 404, 409, 500])(
  'preserves HTTP %s without automatically retrying',
  async (status) => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response('Failure', { status }))
    vi.stubGlobal('fetch', fetcher)
    await expect(
      createSharingApi(createApiClient(), 'token', 'calendar').invite(
        'a@b',
        'EDITOR',
      ),
    ).rejects.toMatchObject({ status, name: 'ApiError' })
    expect(fetcher).toHaveBeenCalledOnce()
  },
)
it('rejects missing data, unsafe IDs, and empty tokens', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  const sharing = createSharingApi(createApiClient(), 'token', 'calendar')
  await expect(sharing.list()).rejects.toThrow('Expected membership data')
  for (const id of ['', '.', '..', '../x', 'a/b', 'a b']) {
    expect(() => createSharingApi(createApiClient(), 'token', id)).toThrow('ID')
    expect(() => sharing.changeRole(id, 'EDITOR')).toThrow('ID')
    await expect(sharing.remove(id)).rejects.toThrow('ID')
  }
  expect(() => createSharingApi(createApiClient(), '', 'calendar')).toThrow(
    'access token',
  )
  expect(fetcher).toHaveBeenCalledOnce()
})
