import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, createApiClient } from './client'

afterEach(() => vi.unstubAllGlobals())

function mockResponse(body: BodyInit | null, init?: ResponseInit) {
  const fetch = vi.fn().mockResolvedValue(new Response(body, init))
  vi.stubGlobal('fetch', fetch)
  return fetch
}

describe('API client', () => {
  it('uses the versioned base and parses JSON', async () => {
    const fetch = mockResponse('{"email":"user@example.com"}', {
      headers: { 'Content-Type': 'application/json; charset=utf-8' },
    })
    expect(await createApiClient().request('me')).toEqual({
      email: 'user@example.com',
    })
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/me')
    expect(init.headers.get('Accept')).toBe('application/json')
    expect(init.headers.has('Authorization')).toBe(false)
    expect(init.headers.has('Content-Type')).toBe(false)
  })

  it('supports an absolute base, JSON body, bearer token, headers and cancellation', async () => {
    const fetch = mockResponse('{"id":"1"}', {
      status: 201,
      headers: { 'Content-Type': 'application/json' },
    })
    const controller = new AbortController()
    await createApiClient('https://backend.example/api/v1/').request(
      '/calendars',
      {
        method: 'POST',
        json: { name: 'Personal' },
        accessToken: 'token',
        headers: { 'X-Request-ID': 'request-1' },
        signal: controller.signal,
      },
    )
    const [url, init] = fetch.mock.calls[0]
    expect(url).toBe('https://backend.example/api/v1/calendars')
    expect(init.method).toBe('POST')
    expect(init.body).toBe('{"name":"Personal"}')
    expect(init.signal).toBe(controller.signal)
    expect(init.headers.get('Authorization')).toBe('Bearer token')
    expect(init.headers.get('Content-Type')).toBe('application/json')
    expect(init.headers.get('X-Request-ID')).toBe('request-1')
  })

  it('does not carry tokens into later requests', async () => {
    const fetch = vi
      .fn()
      .mockImplementation(() =>
        Promise.resolve(new Response(null, { status: 204 })),
      )
    vi.stubGlobal('fetch', fetch)
    const client = createApiClient()
    await client.request('me', { accessToken: 'token' })
    await client.request('me')
    expect(fetch.mock.calls[1][1].headers.has('Authorization')).toBe(false)
  })

  it('returns undefined for no-content responses', async () => {
    mockResponse(null, { status: 204 })
    expect(
      await createApiClient().request('calendars/1', { method: 'DELETE' }),
    ).toBeUndefined()
  })

  it.each([
    [
      401,
      '{"error":"unauthorized"}',
      'application/json',
      { error: 'unauthorized' },
    ],
    [
      400,
      '{"detail":"Invalid name"}',
      'application/problem+json',
      { detail: 'Invalid name' },
    ],
    [502, 'Bad gateway', 'text/plain', 'Bad gateway'],
    [500, 'broken JSON', 'application/json', 'broken JSON'],
    [403, null, undefined, undefined],
  ])(
    'preserves HTTP %s and its error body',
    async (status, body, contentType, expected) => {
      mockResponse(body, {
        status,
        headers: contentType ? { 'Content-Type': contentType } : {},
      })
      const error = await createApiClient()
        .request('me')
        .catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ApiError)
      expect(error).toMatchObject({ status, body: expected })
    },
  )

  it('rejects successful HTML responses instead of treating SPA fallback as data', async () => {
    mockResponse('<html>Calfinity</html>', {
      headers: { 'Content-Type': 'text/html' },
    })
    await expect(createApiClient().request('me')).rejects.toThrow(
      'Expected a JSON API response',
    )
  })

  it('rejects malformed successful JSON', async () => {
    mockResponse('{', { headers: { 'Content-Type': 'application/json' } })
    await expect(createApiClient().request('me')).rejects.toBeInstanceOf(
      SyntaxError,
    )
  })

  it.each([
    new TypeError('Failed to fetch'),
    new DOMException('Aborted', 'AbortError'),
  ])('propagates transport failures without retrying', async (error) => {
    const fetch = vi.fn().mockRejectedValue(error)
    vi.stubGlobal('fetch', fetch)
    await expect(createApiClient().request('me')).rejects.toBe(error)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it.each([
    'https://other.example/me',
    '//other.example/me',
    '../me',
    '%2e%2e/me',
    'a/../../me',
    'a\\me',
    'a/%2fme',
    ' me',
  ])('rejects a path that could escape the API base: %s', async (path) => {
    const fetch = mockResponse(null, { status: 204 })
    await expect(createApiClient().request(path)).rejects.toThrow()
    expect(fetch).not.toHaveBeenCalled()
  })

  it.each([
    '',
    '//other.example',
    'api/v1',
    'javascript:alert(1)',
    '/api?x=1',
    '/api#fragment',
  ])('rejects an invalid API base: %s', (base) => {
    expect(() => createApiClient(base)).toThrow()
  })
})
