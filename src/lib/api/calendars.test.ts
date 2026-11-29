import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient, ApiError } from './client'
import { createCalendarApi } from './calendars'
const calendar = {
  id: 'c1',
  name: 'Personal',
  type: 'PERSONAL',
  color: '#4285F4',
  currentUserRole: 'OWNER',
}
afterEach(() => vi.unstubAllGlobals())
it('uses authenticated calendar routes, payloads, abort signals, and empty deletes', async () => {
  const fetcher = vi.fn().mockImplementation(async (_url, options) =>
    options.method === 'DELETE'
      ? new Response(null, { status: 204 })
      : new Response(JSON.stringify(options.method ? calendar : [calendar]), {
          headers: { 'Content-Type': 'application/json' },
        }),
  )
  vi.stubGlobal('fetch', fetcher)
  const api = createCalendarApi(createApiClient('/api/v1'), 'token')
  const signal = new AbortController().signal
  expect(await api.list(signal)).toEqual([calendar])
  await api.get('c1', signal)
  await api.create({ name: 'Personal', type: 'PERSONAL' }, signal)
  await api.update('c1', { name: 'New', color: '#123456' }, signal)
  expect(await api.delete('c1', signal)).toBeUndefined()
  expect(fetcher.mock.calls.map(([url]) => url)).toEqual([
    '/api/v1/calendars',
    '/api/v1/calendars/c1',
    '/api/v1/calendars',
    '/api/v1/calendars/c1',
    '/api/v1/calendars/c1',
  ])
  for (const [, options] of fetcher.mock.calls) {
    expect(options.headers.get('Authorization')).toBe('Bearer token')
    expect(options.signal).toBe(signal)
  }
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({
    name: 'Personal',
    type: 'PERSONAL',
  })
  expect(JSON.parse(fetcher.mock.calls[3][1].body)).toEqual({
    name: 'New',
    color: '#123456',
  })
})
it.each([400, 401, 403, 404, 409])(
  'preserves HTTP %s without retrying mutations',
  async (status) => {
    const fetcher = vi
      .fn()
      .mockResolvedValue(new Response('failure', { status }))
    vi.stubGlobal('fetch', fetcher)
    await expect(
      createCalendarApi(createApiClient(), 'token').create({
        name: 'X',
        type: 'PERSONAL',
      }),
    ).rejects.toMatchObject({ status, name: 'ApiError' })
    expect(fetcher).toHaveBeenCalledOnce()
  },
)
it('rejects empty success payloads and invalid IDs before requesting', async () => {
  const fetcher = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  const api = createCalendarApi(createApiClient(), 'token')
  await expect(api.list()).rejects.toThrow('Expected calendar data')
  for (const id of ['', '.', '..', '../other', 'a/b', 'a b'])
    expect(() => api.get(id)).toThrow('calendar ID')
  expect(fetcher).toHaveBeenCalledOnce()
  expect(() => createCalendarApi(createApiClient(), '')).toThrow('access token')
})
it('propagates network errors and cancellation', async () => {
  const error = new DOMException('Aborted', 'AbortError')
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(error))
  await expect(
    createCalendarApi(createApiClient(), 'token').list(),
  ).rejects.toBe(error)
  expect(error).not.toBeInstanceOf(ApiError)
})
