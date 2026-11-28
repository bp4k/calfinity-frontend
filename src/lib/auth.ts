import { api } from './api'

const SESSION_KEY = 'calfinity.session'
const LOGIN_KEY = 'calfinity.login-pending'
export interface Session {
  accessToken: string
  expiresAt: number
}
export interface Profile {
  first_name: string | null
  last_name: string | null
  email: string | null
}
export interface AuthState {
  session: Session | null
  message: string
}

export function clearSession() {
  sessionStorage.removeItem(SESSION_KEY)
  sessionStorage.removeItem(LOGIN_KEY)
}

/** Consume callback credentials before rendering or making API requests. */
export function restoreSession(now = Date.now()): AuthState {
  const url = new URL(window.location.href)
  const callback = url.pathname === '/auth/callback'
  if (callback) window.history.replaceState(null, '', '/')
  try {
    if (callback) {
      const pending = sessionStorage.getItem(LOGIN_KEY)
      clearSession()
      const accessToken = url.searchParams.get('access_token')
      const lifetime = Number(url.searchParams.get('expires_in'))
      if (
        !pending ||
        !accessToken ||
        url.searchParams.get('token_type') !== 'Bearer' ||
        !Number.isSafeInteger(lifetime) ||
        lifetime <= 0 ||
        lifetime > 86400
      ) {
        return {
          session: null,
          message: 'Login could not be completed. Please sign in again.',
        }
      }
      const session = { accessToken, expiresAt: now + lifetime * 1000 }
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(session))
      return { session, message: '' }
    }
    const stored = sessionStorage.getItem(SESSION_KEY)
    if (!stored) return { session: null, message: '' }
    const session = JSON.parse(stored) as Session
    if (
      !session ||
      typeof session.accessToken !== 'string' ||
      !session.accessToken ||
      !Number.isFinite(session.expiresAt) ||
      session.expiresAt <= now ||
      session.expiresAt > now + 86400000
    ) {
      clearSession()
      return {
        session: null,
        message: 'Your session expired. Please sign in again.',
      }
    }
    return { session, message: '' }
  } catch {
    try {
      clearSession()
    } catch {
      /* Storage may be disabled. */
    }
    return {
      session: null,
      message:
        'Browser session storage is unavailable or invalid. Enable it and sign in again.',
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
  clearSession()
  sessionStorage.setItem(LOGIN_KEY, 'true')
  window.location.assign(getLoginUrl())
}

export async function getProfile(
  session: Session,
  signal: AbortSignal,
): Promise<Profile> {
  const profile = await api.request<Profile>('me', {
    accessToken: session.accessToken,
    signal,
  })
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
