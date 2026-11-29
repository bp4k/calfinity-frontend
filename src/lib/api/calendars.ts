import type { createApiClient } from './client'

export type CalendarRole = 'OWNER' | 'EDITOR' | 'VIEWER'
export type CalendarType = 'PERSONAL' | 'GROUP'
export interface Calendar {
  id: string
  name: string
  color: string
  type: CalendarType
  currentUserRole: CalendarRole
}
export interface CreateCalendarRequest {
  name: string
  type: CalendarType
  color?: string
}
export interface UpdateCalendarRequest {
  name: string
  color: string
}

function calendarPath(id: string) {
  if (!id || id === '.' || id === '..' || /[\\/\s]/.test(id))
    throw new Error('A calendar ID must be a nonempty path segment')
  return `calendars/${encodeURIComponent(id)}`
}

export function createCalendarApi(
  client: ReturnType<typeof createApiClient>,
  accessToken: string,
) {
  if (!accessToken.trim()) throw new Error('An access token is required')
  async function data<T>(result: Promise<T | undefined>): Promise<T> {
    const value = await result
    if (value == null) throw new Error('Expected calendar data in the response')
    return value
  }
  return {
    list: (signal?: AbortSignal) =>
      data(client.request<Calendar[]>('calendars', { accessToken, signal })),
    get: (id: string, signal?: AbortSignal) =>
      data(client.request<Calendar>(calendarPath(id), { accessToken, signal })),
    create: (json: CreateCalendarRequest, signal?: AbortSignal) =>
      data(
        client.request<Calendar>('calendars', {
          method: 'POST',
          accessToken,
          json,
          signal,
        }),
      ),
    update: (id: string, json: UpdateCalendarRequest, signal?: AbortSignal) =>
      data(
        client.request<Calendar>(calendarPath(id), {
          method: 'PUT',
          accessToken,
          json,
          signal,
        }),
      ),
    async delete(id: string, signal?: AbortSignal): Promise<void> {
      await client.request(calendarPath(id), {
        method: 'DELETE',
        accessToken,
        signal,
      })
    },
  }
}
