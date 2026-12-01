import { afterEach, expect, it, vi } from 'vitest'
import { createApiClient } from './client'
import { exportCalendar } from './calendar-export'
const range = { start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z' }
const ics =
  'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nSUMMARY:Family café\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n'
afterEach(() => vi.unstubAllGlobals())
it('downloads UTF-8 calendar content with auth, the exact range, and no cache', async () => {
  const fetcher = vi.fn().mockResolvedValue(
    new Response(ics, {
      headers: { 'Content-Type': 'text/calendar;charset=UTF-8' },
    }),
  )
  vi.stubGlobal('fetch', fetcher)
  const signal = new AbortController().signal
  const file = await exportCalendar(
    createApiClient('https://backend.example/api/v1'),
    'secret',
    'cal:1',
    range,
    signal,
  )
  expect(await file.text()).toBe(ics)
  expect(file.type).toBe('text/calendar;charset=utf-8')
  const [url, init] = fetcher.mock.calls[0]
  const parsed = new URL(url)
  expect(parsed.origin + parsed.pathname).toBe(
    'https://backend.example/api/v1/calendars/cal%3A1/calendar.ics',
  )
  expect(Object.fromEntries(parsed.searchParams)).toEqual(range)
  expect(url).not.toContain('secret')
  expect(init.headers.get('Authorization')).toBe('Bearer secret')
  expect(init.headers.get('Accept')).toBe('text/calendar')
  expect(init.cache).toBe('no-store')
  expect(init.redirect).toBe('error')
  expect(init.signal).toBe(signal)
})
it('accepts an empty calendar as a valid export', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      new Response('BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n', {
        headers: { 'Content-Type': 'TEXT/CALENDAR; charset=utf-8' },
      }),
    ),
  )
  await expect(
    exportCalendar(createApiClient(), 'token', 'cal', range),
  ).resolves.toBeInstanceOf(Blob)
})
it.each([400, 401, 403, 404, 422, 503])(
  'preserves HTTP %s and structured error bodies without retry',
  async (status) => {
    const body = { code: 'EXPORT_FAILED', message: 'failure' }
    const fetcher = vi.fn().mockResolvedValue(
      new Response(JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    vi.stubGlobal('fetch', fetcher)
    await expect(
      exportCalendar(createApiClient(), 'token', 'cal', range),
    ).rejects.toMatchObject({ status, body })
    expect(fetcher).toHaveBeenCalledOnce()
  },
)
it.each([
  ['text/html', '<html>Sign in</html>'],
  ['application/json', '{}'],
  ['text/calendar', '<html>Oops</html>'],
  ['text/calendar', 'BEGIN:VCALENDAR\r\n'],
  ['text/calendar', ''],
  ['', ics],
])(
  'rejects a successful response with MIME %s and invalid calendar content',
  async (type, body) => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(body, { headers: { 'Content-Type': type } }),
        ),
    )
    await expect(
      exportCalendar(createApiClient(), 'token', 'cal', range),
    ).rejects.toThrow()
  },
)
it('keeps JSON methods strict even when the client also supports calendar downloads', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response(ics, { headers: { 'Content-Type': 'text/calendar' } }),
      ),
  )
  await expect(createApiClient().request('calendars')).rejects.toThrow(
    'Expected a JSON API response',
  )
})
it('rejects unsafe IDs, blank tokens, and invalid ranges before requesting', async () => {
  const fetcher = vi.fn()
  vi.stubGlobal('fetch', fetcher)
  const client = createApiClient()
  for (const id of ['', '.', '..', '../x', 'x/y', 'a b'])
    await expect(exportCalendar(client, 'token', id, range)).rejects.toThrow(
      'ID',
    )
  await expect(exportCalendar(client, '', 'cal', range)).rejects.toThrow(
    'access token',
  )
  for (const invalid of [
    { start: 'bad', end: range.end },
    { start: range.end, end: range.start },
    { start: range.start, end: range.start },
  ])
    await expect(
      exportCalendar(client, 'token', 'cal', invalid),
    ).rejects.toThrow('range')
  expect(fetcher).not.toHaveBeenCalled()
})
it('propagates cancellation without retrying', async () => {
  const error = new DOMException('Aborted', 'AbortError')
  const fetcher = vi.fn().mockRejectedValue(error)
  vi.stubGlobal('fetch', fetcher)
  await expect(
    exportCalendar(createApiClient(), 'token', 'cal', range),
  ).rejects.toBe(error)
  expect(fetcher).toHaveBeenCalledOnce()
})
