/**
 * Browser credentials. The active session lives in memory and is mirrored to
 * localStorage so a page reload keeps the person signed in. Token refreshes do
 * not remount open editors.
 */
export interface Credentials {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
}

const STORAGE_KEY = 'calfinity.session'

function persist(credentials: Credentials) {
  try {
    const { accessToken, refreshToken, expiresAt } = credentials
    localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({ accessToken, refreshToken, expiresAt }),
    )
  } catch {
    // Storage disabled or full: the session still works until the page closes.
  }
}

function forget() {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Nothing stored.
  }
}

/** Credentials saved by an earlier page load, if they can still be used or refreshed. */
export function restoreSession(): Credentials | null {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
    if (
      stored &&
      typeof stored.accessToken === 'string' &&
      stored.accessToken &&
      (stored.refreshToken === undefined ||
        typeof stored.refreshToken === 'string') &&
      (stored.expiresAt === undefined ||
        typeof stored.expiresAt === 'number') &&
      // An expired token without a refresh token cannot be renewed.
      (stored.refreshToken ||
        !stored.expiresAt ||
        stored.expiresAt > Date.now())
    )
      return {
        accessToken: stored.accessToken,
        refreshToken: stored.refreshToken || undefined,
        expiresAt: stored.expiresAt,
      }
  } catch {
    // Unreadable storage or corrupt value.
  }
  forget()
  return null
}
type Session = Credentials & {
  initialToken: string
  active: boolean
  renew: (refreshToken: string) => Promise<Credentials>
  pending?: Promise<void>
}
let session: Session | undefined

export function hasSession(token: string) {
  return (
    !!session &&
    (token === session.initialToken || token === session.accessToken)
  )
}

export class SessionExpiredError extends Error {
  constructor() {
    super('Your session has expired. Sign in again.')
  }
}

export function startSession(
  credentials: Credentials,
  renew: Session['renew'],
) {
  if (session) session.active = false
  const current: Session = {
    ...credentials,
    initialToken: credentials.accessToken,
    active: true,
    renew,
  }
  session = current
  persist(current)
  return () => {
    if (session === current) {
      current.active = false
      session = undefined
    }
  }
}

export async function sessionAccessToken(
  token: string,
  rejectedToken?: string,
) {
  const current = session
  if (
    !current ||
    (token !== current.initialToken && token !== current.accessToken)
  )
    return token
  if (!current.active) throw new SessionExpiredError()
  const due =
    current.expiresAt !== undefined && current.expiresAt <= Date.now() + 30_000
  if (due || rejectedToken === current.accessToken || current.pending) {
    if (!current.refreshToken) throw new SessionExpiredError()
    current.pending ??= current
      .renew(current.refreshToken)
      .then((credentials) => {
        Object.assign(current, credentials)
        if (current.active && session === current) persist(current)
      })
      .catch((error: unknown) => {
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          error.status === 401
        ) {
          current.active = false
          if (session === current) forget()
          throw new SessionExpiredError()
        }
        throw error
      })
      .finally(() => {
        current.pending = undefined
      })
    await current.pending
  }
  if (!current.active) throw new SessionExpiredError()
  return current.accessToken
}

/** Close locally immediately, then revoke the latest token even if rotation was in flight. */
export async function endSession() {
  const current = session
  session = undefined
  forget()
  if (!current) return undefined
  current.active = false
  try {
    await current.pending
  } catch {
    /* Local sign-out still succeeds. */
  }
  return current.refreshToken
}
