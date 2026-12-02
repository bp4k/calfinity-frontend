import type { createApiClient } from './client'
import type { CalendarRole } from './calendars'

export type MemberRole = Exclude<CalendarRole, 'OWNER'>
export interface Membership {
  userId: string
  email?: string | null
  role: CalendarRole
  status: 'ACTIVE' | 'PENDING'
  joinedAt: string
}

function segment(id: string) {
  if (!id || id === '.' || id === '..' || /[\\/\s]/.test(id))
    throw new Error('An ID must be a nonempty path segment')
  return encodeURIComponent(id)
}

/** Member IDs are userId values, not membership-row IDs. */
export function createSharingApi(
  client: ReturnType<typeof createApiClient>,
  accessToken: string,
  calendarId: string,
) {
  if (!accessToken.trim()) throw new Error('An access token is required')
  const path = `calendars/${segment(calendarId)}/members`
  async function data<T>(result: Promise<T | undefined>): Promise<T> {
    const value = await result
    if (value == null)
      throw new Error('Expected membership data in the response')
    return value
  }
  return {
    list: (signal?: AbortSignal) =>
      data(client.request<Membership[]>(path, { accessToken, signal })),
    invite: (email: string, role: MemberRole, signal?: AbortSignal) =>
      data(
        client.request<Membership>(path, {
          method: 'POST',
          accessToken,
          json: { email: email.trim(), role },
          signal,
        }),
      ),
    changeRole: (userId: string, role: MemberRole, signal?: AbortSignal) =>
      data(
        client.request<Membership>(`${path}/${segment(userId)}`, {
          method: 'PUT',
          accessToken,
          json: { role },
          signal,
        }),
      ),
    async remove(userId: string, signal?: AbortSignal): Promise<void> {
      await client.request(`${path}/${segment(userId)}`, {
        method: 'DELETE',
        accessToken,
        signal,
      })
    },
  }
}
