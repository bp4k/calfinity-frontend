import { hasSession, sessionAccessToken, SessionExpiredError } from '../session'

export class ApiError extends Error {
  readonly status: number
  readonly body: unknown

  constructor(status: number, statusText: string, body: unknown) {
    super(`API request failed: ${status}${statusText ? ` ${statusText}` : ''}`)
    this.name = 'ApiError'
    this.status = status
    this.body = body
  }
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  json?: unknown
  accessToken?: string
}

/** Paths are relative to the API base, e.g. `me` or `calendars`. */
export function createApiClient(baseUrl = '/api/v1') {
  const base = baseUrl.trim().replace(/\/+$/, '')
  if (!base || (!base.startsWith('/') && !/^https?:\/\//i.test(base))) {
    throw new Error(
      'API base URL must be an absolute HTTP(S) URL or root-relative path',
    )
  }
  if (base.startsWith('//') || /[?#]/.test(base)) {
    throw new Error(
      'API base URL must not contain a query, fragment, or protocol-relative URL',
    )
  }

  async function read(path: string, options: RequestOptions = {}) {
    // Keep requests on the configured API origin and under its base path.
    if (/^[a-z][a-z\d+.-]*:/i.test(path) || path.startsWith('//')) {
      throw new Error('API request path must be relative to the API base')
    }
    const relativePath = path.replace(/^\//, '')
    const pathname = relativePath.split(/[?#]/, 1)[0]
    if (
      pathname.split('/').some((segment) => {
        const decoded = decodeURIComponent(segment)
        return decoded === '.' || decoded === '..' || /[\\/]/.test(decoded)
      }) ||
      /[\\\s]/.test(path)
    ) {
      throw new Error(
        'API request path must not contain traversal or whitespace',
      )
    }

    const { json, accessToken, headers: initialHeaders, ...init } = options
    const headers = new Headers(initialHeaders)
    if (!headers.has('Accept')) headers.set('Accept', 'application/json')
    if (json !== undefined) headers.set('Content-Type', 'application/json')
    async function resolveToken(rejectedToken?: string) {
      try {
        return accessToken
          ? await sessionAccessToken(accessToken, rejectedToken)
          : undefined
      } catch (error) {
        if (error instanceof SessionExpiredError)
          throw new ApiError(401, 'Unauthorized', undefined)
        throw error
      }
    }
    const token =
      accessToken && hasSession(accessToken)
        ? await resolveToken()
        : accessToken
    if (token) headers.set('Authorization', `Bearer ${token}`)
    init.signal?.throwIfAborted()

    const send = () =>
      fetch(`${base}/${relativePath}`, {
        ...init,
        headers,
        body: json === undefined ? undefined : JSON.stringify(json),
      })
    let response = await send()
    // Only reads may be replayed: retrying an event mutation could duplicate it.
    if (
      response.status === 401 &&
      token &&
      accessToken &&
      hasSession(accessToken) &&
      (!init.method || init.method.toUpperCase() === 'GET')
    ) {
      const renewed = await resolveToken(token)
      init.signal?.throwIfAborted()
      if (renewed !== token) {
        headers.set('Authorization', `Bearer ${renewed}`)
        response = await send()
      }
    }
    const text = await response.text()
    let body: unknown = text || undefined
    const contentType = response.headers
      .get('Content-Type')
      ?.split(';', 1)[0]
      .trim()
      .toLowerCase()
    const isJson =
      contentType === 'application/json' || contentType?.endsWith('+json')
    if (text && isJson) {
      try {
        body = JSON.parse(text)
      } catch (error) {
        if (response.ok) throw error
        // Preserve malformed error responses for callers without hiding HTTP status.
      }
    }
    if (!response.ok)
      throw new ApiError(response.status, response.statusText, body)
    return { body, text, contentType, isJson }
  }

  return {
    async request<T = unknown>(
      path: string,
      options: RequestOptions = {},
    ): Promise<T | undefined> {
      const result = await read(path, options)
      if (result.text && !result.isJson)
        throw new Error('Expected a JSON API response')
      return result.body as T | undefined
    },
    /** Download typed text without relaxing JSON response checks for other requests. */
    async requestText(
      path: string,
      expectedContentType: string,
      options: RequestOptions = {},
    ): Promise<string> {
      const headers = new Headers(options.headers)
      headers.set('Accept', expectedContentType)
      const result = await read(path, { ...options, headers })
      if (
        result.contentType !== expectedContentType.toLowerCase() ||
        !result.text
      )
        throw new Error(
          `Expected a nonempty ${expectedContentType} API response`,
        )
      return result.text
    },
  }
}
