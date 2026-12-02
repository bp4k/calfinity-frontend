import { api } from './api'

const LOGIN_KEY = 'calfinity.login-pending'
export interface Profile {
  first_name: string | null
  last_name: string | null
  email: string | null
}
export interface LoginResult {
  accessToken: string | null
  message: string
  refreshToken?: string
  expiresAt?: number
}

/** Consume callback credentials before rendering or making API requests. */
export function readLoginCallback(): LoginResult {
  const url = new URL(window.location.href)
  if (url.pathname !== '/auth/callback')
    return { accessToken: null, message: '' }
  window.history.replaceState(null, '', '/')
  try {
    const pending = sessionStorage.getItem(LOGIN_KEY)
    sessionStorage.removeItem(LOGIN_KEY)
    const parameters = url.hash
      ? new URLSearchParams(url.hash.slice(1))
      : url.searchParams
    const accessToken = parameters.get('access_token')
    const lifetime = Number(parameters.get('expires_in'))
    if (
      !pending ||
      !accessToken ||
      parameters.get('token_type') !== 'Bearer' ||
      !Number.isSafeInteger(lifetime) ||
      lifetime <= 0
    ) {
      return {
        accessToken: null,
        message: 'Login could not be completed. Please sign in again.',
      }
    }
    return {
      accessToken,
      refreshToken: parameters.get('refresh_token') || undefined,
      expiresAt: Date.now() + lifetime * 1000,
      message: '',
    }
  } catch {
    return {
      accessToken: null,
      message:
        'Unable to complete login. Enable browser session storage and sign in again.',
    }
  }
}

export function getLoginUrl() {
  const base = import.meta.env.VITE_API_BASE_URL || '/api/v1'
  const login = new URL(
    `${base.replace(/\/+$/, '')}/login`,
    window.location.origin,
  )
  login.searchParams.set('target', `${window.location.origin}/auth/callback`)
  return login.href
}

export function beginLogin() {
  sessionStorage.setItem(LOGIN_KEY, 'true')
  window.location.assign(getLoginUrl())
}

export async function getProfile(
  accessToken: string,
  signal: AbortSignal,
): Promise<Profile> {
  const profile = await api.request<Profile>('me', { accessToken, signal })
  if (
    !profile ||
    !['first_name', 'last_name', 'email'].every((key) => {
      const value = profile[key as keyof Profile]
      return value === null || typeof value === 'string'
    })
  )
    throw new Error('Invalid profile response')
  return profile
}
