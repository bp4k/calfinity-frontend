// @vitest-environment jsdom
import { beforeEach, expect, it, vi } from 'vitest'
import { clearSession, getLoginUrl, getProfile, restoreSession } from './auth'

beforeEach(() => {
  sessionStorage.clear()
  history.replaceState(null, '', '/')
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})
const now = 1000
function callback(
  query = 'access_token=secret&token_type=Bearer&expires_in=60',
) {
  sessionStorage.setItem('calfinity.login-pending', 'true')
  history.replaceState(null, '', `/auth/callback?${query}`)
}
it('consumes a callback, scrubs credentials and restores the session across reloads', () => {
  callback()
  expect(restoreSession(now)).toEqual({
    session: { accessToken: 'secret', expiresAt: 61000 },
    message: '',
  })
  expect(location.pathname + location.search).toBe('/')
  expect(sessionStorage.getItem('calfinity.login-pending')).toBeNull()
  expect(restoreSession(now).session?.accessToken).toBe('secret')
})
it.each([
  '',
  'access_token=x&token_type=Bearer&expires_in=0',
  'access_token=x&token_type=Bearer&expires_in=-1',
  'access_token=x&token_type=Bearer&expires_in=Infinity',
  'access_token=x&token_type=Other&expires_in=60',
])('rejects invalid callback %s and removes URL credentials', (query) => {
  callback(query)
  expect(restoreSession(now).session).toBeNull()
  expect(location.search).toBe('')
})
it('rejects unsolicited callbacks', () => {
  callback()
  sessionStorage.removeItem('calfinity.login-pending')
  expect(restoreSession(now).session).toBeNull()
})
it('expires a restored session', () => {
  callback()
  restoreSession(now)
  expect(restoreSession(61000).session).toBeNull()
  expect(sessionStorage.getItem('calfinity.session')).toBeNull()
})
it('handles corrupt storage without crashing', () => {
  sessionStorage.setItem('calfinity.session', 'not-json')
  expect(restoreSession(now).session).toBeNull()
})
it('clears the session on sign out', () => {
  callback()
  restoreSession(now)
  clearSession()
  expect(restoreSession(now).session).toBeNull()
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
      getProfile(
        { accessToken: 'secret', expiresAt: 61000 },
        new AbortController().signal,
      ),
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
