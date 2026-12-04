import type { createApiClient, RequestOptions } from './client'

export type CalendarSystem = 'GREGORIAN' | 'HIJRI' | 'MALAYALAM'
/**
 * Source-calendar recurrence unit. YEARLY advances from the original month/day
 * by source years and skips nonexistent dates without consuming the count.
 * The backend expands dates; preview and save send the same rule unchanged.
 */
export type RecurrenceFrequency =
  'DAILY' | 'WEEKLY' | 'SELECTED_DAYS' | 'MONTHLY' | 'YEARLY'

/** Source-calendar fields, not a JavaScript Date or an already converted UTC date. */
export interface SourceDateDto {
  year: number
  month: number
  day: number
  time?: string
}

export interface RecurrenceRuleDto {
  frequency: RecurrenceFrequency
  interval: number
  daysOfWeek?: string[]
  occurrenceCount?: number
  endDate?: SourceDateDto
}

export interface CreateEventRequestDto {
  calendarId: string
  title: string
  description?: string
  location?: string
  allDay: boolean
  timeZone?: string
  sourceSystem: CalendarSystem
  sourceStart: SourceDateDto
  sourceEnd?: SourceDateDto
  recurrence?: RecurrenceRuleDto
}

export interface UpdateEventRequestDto extends CreateEventRequestDto {
  version: number
}

export interface EventResponseDto extends CreateEventRequestDto {
  id: string
  version: number
}

export type EventModel = EventResponseDto

export interface RecurrencePreviewRequestDto {
  allDay: boolean
  timeZone: string
  sourceSystem: CalendarSystem
  sourceStart: SourceDateDto
  sourceEnd: SourceDateDto
  recurrence?: RecurrenceRuleDto
}

export interface RecurrencePreviewOccurrence {
  sourceSystem?: CalendarSystem
  sourceDate?: SourceDateDto
  gregorianStart: string
  gregorianEnd: string
  allDay: boolean
}

export interface ApiErrorResponseDto {
  code: string
  message: string
  fieldErrors?: Record<string, string>
}

export interface EventRequestOptions {
  signal?: AbortSignal
}

function encodeId(id: string): string {
  if (!id || id === '.' || id === '..' || /[\\/\s]/.test(id)) {
    throw new Error('An event or calendar ID must be a nonempty path segment')
  }
  return encodeURIComponent(id)
}

/** Supply the auth context's token getter; no tokens are cached or stored here. */
export function createEventApi(
  client: ReturnType<typeof createApiClient>,
  getAccessToken: () => Promise<string>,
) {
  async function request<T>(
    path: string,
    options: RequestOptions,
  ): Promise<T | undefined> {
    const accessToken = await getAccessToken()
    if (!accessToken?.trim()) throw new Error('An access token is required')
    return client.request<T>(path, { ...options, accessToken })
  }

  async function requestData<T>(
    path: string,
    options: RequestOptions,
  ): Promise<T> {
    const result = await request<T>(path, options)
    if (result === undefined || result === null) {
      throw new Error('Expected event data in the API response')
    }
    return result
  }

  return {
    previewRecurrence(
      preview: RecurrencePreviewRequestDto,
      options: EventRequestOptions = {},
    ): Promise<RecurrencePreviewOccurrence[]> {
      return requestData('events/recurrence/preview', {
        ...options,
        method: 'POST',
        json: preview,
      })
    },
    getEvent(
      eventId: string,
      options: EventRequestOptions = {},
    ): Promise<EventModel> {
      return requestData(`events/${encodeId(eventId)}`, {
        ...options,
        method: 'GET',
      })
    },

    /** Returns stored event definitions, not expanded recurring occurrences. */
    getEvents(
      calendarId: string,
      options: EventRequestOptions = {},
    ): Promise<EventModel[]> {
      return requestData(`calendars/${encodeId(calendarId)}/events`, {
        ...options,
        method: 'GET',
      })
    },

    createEvent(
      event: CreateEventRequestDto,
      options: EventRequestOptions = {},
    ): Promise<EventModel> {
      return requestData('events', { ...options, method: 'POST', json: event })
    },

    updateEvent(
      eventId: string,
      event: UpdateEventRequestDto,
      options: EventRequestOptions = {},
    ): Promise<EventModel> {
      return requestData(`events/${encodeId(eventId)}`, {
        ...options,
        method: 'PUT',
        json: event,
      })
    },

    async deleteEvent(
      eventId: string,
      options: EventRequestOptions = {},
    ): Promise<void> {
      await request(`events/${encodeId(eventId)}`, {
        ...options,
        method: 'DELETE',
      })
    },
  }
}
