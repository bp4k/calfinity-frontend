import { afterEach, expect, it, vi } from 'vitest'

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.resetModules()
})

it.each([
  [undefined, '/api/v1/me'],
  ['', '/api/v1/me'],
  ['https://backend.example/api/v1', 'https://backend.example/api/v1/me'],
])(
  'configures the shared client from VITE_API_BASE_URL=%s',
  async (base, expected) => {
    vi.stubEnv('VITE_API_BASE_URL', base)
    const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    vi.stubGlobal('fetch', fetch)
    const { api } = await import('./index')
    await api.request('me')
    expect(fetch.mock.calls[0][0]).toBe(expected)
  },
)
