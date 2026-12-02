/** Browser credentials live only in memory. Refreshing does not remount open editors. */
export interface Credentials {
  accessToken: string
  refreshToken?: string
  expiresAt?: number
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
      })
      .catch((error: unknown) => {
        if (
          error &&
          typeof error === 'object' &&
          'status' in error &&
          error.status === 401
        ) {
          current.active = false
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
  if (!current) return undefined
  current.active = false
  try {
    await current.pending
  } catch {
    /* Local sign-out still succeeds. */
  }
  return current.refreshToken
}
