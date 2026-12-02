// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { getLoginUrl, getProfile, readLoginCallback } from './auth'

beforeEach(() => {
  sessionStorage.clear()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
function callback(
  query = 'access_token=secret&token_type=Bearer&expires_in=60',
) {
  sessionStorage.setItem('calfinity.login-pending', 'true')
  history.replaceState(null, '', `/auth/callback?${query}`)
}
it('consumes a callback without persisting credentials and removes them from the URL', () => {
  callback()
  expect(readLoginCallback()).toEqual({
    accessToken: 'secret',
    refreshToken: undefined,
    expiresAt: expect.any(Number),
    message: '',
  })
  expect(location.pathname + location.search).toBe('/')
  expect(sessionStorage.length).toBe(0)
  expect(readLoginCallback().accessToken).toBeNull()
})
it.each([
  '',
  'access_token=x&token_type=Bearer&expires_in=0',
  'access_token=x&token_type=Bearer&expires_in=-1',
  'access_token=x&token_type=Bearer&expires_in=Infinity',
  'access_token=x&token_type=Other&expires_in=60',
])('rejects invalid callback %s and removes URL credentials', (query) => {
  callback(query)
  expect(readLoginCallback().accessToken).toBeNull()
  expect(location.search).toBe('')
})
it('rejects unsolicited callbacks', () => {
  callback()
  sessionStorage.removeItem('calfinity.login-pending')
  expect(readLoginCallback().accessToken).toBeNull()
})
it('consumes fragment credentials including refresh token and removes all URL credentials', () => {
  sessionStorage.setItem('calfinity.login-pending', 'true')
  history.replaceState(
    null,
    '',
    '/auth/callback#access_token=secret&token_type=Bearer&expires_in=300&refresh_token=refresh-secret',
  )
  expect(readLoginCallback()).toEqual({
    accessToken: 'secret',
    refreshToken: 'refresh-secret',
    expiresAt: expect.any(Number),
    message: '',
  })
  expect(location.pathname + location.search + location.hash).toBe('/')
  expect(sessionStorage.length).toBe(0)
})
it('handles unavailable storage and still removes credentials from the URL', () => {
  callback()
  vi.spyOn(Object.getPrototypeOf(sessionStorage), 'getItem').mockImplementation(
    () => {
      throw new Error('Blocked')
    },
  )
  expect(readLoginCallback().accessToken).toBeNull()
  expect(location.search).toBe('')
})
it('rejects an invalid profile payload', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValue(
        new Response('{}', { headers: { 'Content-Type': 'application/json' } }),
      ),
  )
  try {
    await expect(
      getProfile('secret', new AbortController().signal),
    ).rejects.toThrow('Invalid profile')
  } finally {
    vi.unstubAllGlobals()
  }
})
it.each(['/api/v1', 'https://backend.example/api/v1/'])(
  'builds a backend login URL with the exact frontend callback for %s',
  (base) => {
    vi.stubEnv('VITE_API_BASE_URL', base)
    const url = new URL(getLoginUrl())
    expect(url.pathname).toBe('/api/v1/login')
    expect(url.origin).toBe(
      base.startsWith('https') ? 'https://backend.example' : location.origin,
    )
    expect(url.searchParams.get('target')).toBe(
      `${location.origin}/auth/callback`,
    )
  },
)
