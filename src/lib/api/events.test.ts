import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiError, createApiClient } from './client'
import { createEventApi } from './events'
import type { CreateEventRequestDto, EventResponseDto } from './events'

const input: CreateEventRequestDto = {
  calendarId: 'calendar-1',
  title: 'Team meeting',
  description: 'Discuss the project',
  location: 'Library',
  allDay: false,
  timeZone: 'America/New_York',
  sourceSystem: 'GREGORIAN',
  sourceStart: { year: 2026, month: 11, day: 29, time: '10:00:00' },
  sourceEnd: { year: 2026, month: 11, day: 29, time: '11:00:00' },
}
const saved: EventResponseDto = { ...input, id: 'event-1', version: 0 }

afterEach(() => vi.unstubAllGlobals())

function setup(body: unknown = saved, status = 200) {
  const fetch = vi.fn().mockImplementation(() =>
    Promise.resolve(
      new Response(body === undefined ? null : JSON.stringify(body), {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    ),
  )
  vi.stubGlobal('fetch', fetch)
  const token = vi.fn().mockResolvedValue('access-token')
  return { fetch, token, events: createEventApi(createApiClient(), token) }
}

describe('event API', () => {
  it('loads a single stored event with authentication and cancellation', async () => {
    const { events, fetch } = setup()
    const controller = new AbortController()
    expect(
      await events.getEvent('event-1', { signal: controller.signal }),
    ).toEqual(saved)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/events/event-1')
    expect(options.headers.get('Authorization')).toBe('Bearer access-token')
    expect(options.signal).toBe(controller.signal)
  })
  it('loads event definitions from the calendar endpoint', async () => {
    const { events, fetch } = setup([saved])
    expect(await events.getEvents('calendar-1')).toEqual([saved])
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/calendars/calendar-1/events')
    expect(options.method).toBe('GET')
    expect(options.headers.get('Authorization')).toBe('Bearer access-token')
  })

  it('accepts an empty calendar', async () => {
    const { events } = setup([])
    expect(await events.getEvents('calendar-1')).toEqual([])
  })

  it('creates an event without converting source dates or stripping recurrence', async () => {
    const { events, fetch } = setup(saved, 201)
    const event: CreateEventRequestDto = {
      ...input,
      sourceSystem: 'HIJRI',
      sourceStart: { year: 1448, month: 6, day: 19, time: '10:00:00' },
      recurrence: { frequency: 'MONTHLY', interval: 1, occurrenceCount: 3 },
    }
    expect(await events.createEvent(event)).toEqual(saved)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/events')
    expect(options.method).toBe('POST')
    expect(options.headers.get('Content-Type')).toBe('application/json')
    expect(JSON.parse(options.body)).toEqual(event)
    expect(fetch).toHaveBeenCalledTimes(1)
  })

  it('updates an all-day event with its version and cancellation signal', async () => {
    const { events, fetch } = setup()
    const controller = new AbortController()
    const event = {
      ...input,
      allDay: true,
      timeZone: undefined,
      sourceStart: { year: 2026, month: 11, day: 29 },
      sourceEnd: { year: 2026, month: 11, day: 30 },
      version: 4,
    }
    expect(
      await events.updateEvent('event-1', event, { signal: controller.signal }),
    ).toEqual(saved)
    const [url, options] = fetch.mock.calls[0]
    expect(url).toBe('/api/v1/events/event-1')
    expect(options.method).toBe('PUT')
    expect(options.signal).toBe(controller.signal)
    expect(JSON.parse(options.body)).toEqual(JSON.parse(JSON.stringify(event)))
  })

  it('deletes without requiring a response body', async () => {
    const { events, fetch } = setup(null, 204)
    // A 204 response cannot have a body.
    fetch.mockResolvedValue(new Response(null, { status: 204 }))
    expect(await events.deleteEvent('event-1')).toBeUndefined()
    expect(fetch.mock.calls[0][0]).toBe('/api/v1/events/event-1')
    expect(fetch.mock.calls[0][1].method).toBe('DELETE')
    expect(fetch.mock.calls[0][1].headers.has('Content-Type')).toBe(false)
  })

  it('gets a fresh token for each call and uses the supplied API base', async () => {
    const { fetch, token } = setup([])
    token.mockResolvedValueOnce('first').mockResolvedValueOnce('second')
    const events = createEventApi(
      createApiClient('https://backend.example/api/v1'),
      token,
    )
    await events.getEvents('calendar-1')
    await events.getEvents('calendar-1')
    expect(fetch.mock.calls[0][0]).toBe(
      'https://backend.example/api/v1/calendars/calendar-1/events',
    )
    expect(fetch.mock.calls[0][1].headers.get('Authorization')).toBe(
      'Bearer first',
    )
    expect(fetch.mock.calls[1][1].headers.get('Authorization')).toBe(
      'Bearer second',
    )
  })

  it.each([400, 401, 403, 404, 409])(
    'preserves HTTP %s and field errors without retrying',
    async (status) => {
      const body = {
        code: 'EVENT_ERROR',
        message: 'Cannot save event',
        fieldErrors: { title: 'Required' },
      }
      const { events, fetch } = setup(body, status)
      const error = await events
        .createEvent(input)
        .catch((error: unknown) => error)
      expect(error).toBeInstanceOf(ApiError)
      expect(error).toMatchObject({ status, body })
      expect(fetch).toHaveBeenCalledTimes(1)
    },
  )

  it.each([null, undefined])(
    'rejects an empty successful data response: %s',
    async (body) => {
      const { events } = setup()
      vi.stubGlobal(
        'fetch',
        vi.fn().mockResolvedValue(
          new Response(body === undefined ? null : 'null', {
            headers: { 'Content-Type': 'application/json' },
          }),
        ),
      )
      await expect(events.getEvents('calendar-1')).rejects.toThrow(
        'Expected event data',
      )
    },
  )

  it.each(['', ' ', '.', '..', '../events', 'a/b', 'a\\b'])(
    'rejects an invalid ID: %s',
    async (id) => {
      const { events, fetch } = setup()
      await expect(async () => events.getEvents(id)).rejects.toThrow()
      expect(fetch).not.toHaveBeenCalled()
    },
  )

  it('encodes reserved characters in IDs', async () => {
    const { events, fetch } = setup([])
    await events.getEvents('calendar?#')
    expect(fetch.mock.calls[0][0]).toBe(
      '/api/v1/calendars/calendar%3F%23/events',
    )
  })

  it('does not send a request if token retrieval fails or returns an empty token', async () => {
    const { events, token, fetch } = setup()
    const error = new Error('Token refresh failed')
    token.mockRejectedValueOnce(error).mockResolvedValueOnce(' ')
    await expect(events.createEvent(input)).rejects.toBe(error)
    await expect(events.createEvent(input)).rejects.toThrow(
      'An access token is required',
    )
    expect(fetch).not.toHaveBeenCalled()
  })

  it('propagates network and cancellation errors without retrying a mutation', async () => {
    const { events, fetch } = setup()
    for (const error of [
      new TypeError('Network error'),
      new DOMException('Aborted', 'AbortError'),
    ]) {
      fetch.mockRejectedValueOnce(error)
      await expect(events.createEvent(input)).rejects.toBe(error)
    }
    expect(fetch).toHaveBeenCalledTimes(2)
  })
})
