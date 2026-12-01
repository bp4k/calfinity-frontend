// @vitest-environment jsdom
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import CalendarWorkspace from './CalendarWorkspace'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('opens a stored event for editing and refreshes its visible occurrence after saving', async () => {
  const now = new Date()
  const sourceDate = {
    year: now.getFullYear(),
    month: now.getMonth() + 1,
    day: now.getDate(),
  }
  const calendar = {
    id: 'one',
    name: 'Work',
    type: 'GROUP',
    currentUserRole: 'EDITOR',
    color: '#4285F4',
  }
  let stored = {
    id: 'editable-event',
    calendarId: 'one',
    title: 'Original meeting',
    allDay: false,
    sourceSystem: 'GREGORIAN',
    timeZone: 'UTC',
    version: 3,
    sourceStart: { ...sourceDate, time: '09:00:00' },
    sourceEnd: { ...sourceDate, time: '10:00:00' },
  }
  const rangeUrls: string[] = []
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const url = String(input)
      let body: unknown = [calendar]
      if (url.endsWith('/events/editable-event')) {
        if (options?.method === 'PUT') {
          const request = JSON.parse(String(options.body))
          expect(request.version).toBe(3)
          stored = { ...stored, ...request, version: 4 }
        }
        body = stored
      } else if (url.includes('/occurrences?')) {
        rangeUrls.push(url)
        body = [
          {
            eventId: stored.id,
            calendarId: 'one',
            title: stored.title,
            allDay: false,
            gregorianStart: new Date(
              Date.UTC(
                sourceDate.year,
                sourceDate.month - 1,
                sourceDate.day,
                9,
              ),
            ).toISOString(),
            gregorianEnd: new Date(
              Date.UTC(
                sourceDate.year,
                sourceDate.month - 1,
                sourceDate.day,
                10,
              ),
            ).toISOString(),
          },
        ]
      }
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      })
    },
  )
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  fireEvent.click((await screen.findAllByText('Original meeting'))[0])
  await userEvent.click(screen.getByRole('button', { name: 'Edit event' }))
  await waitFor(() =>
    expect(
      (screen.getByLabelText('Event title') as HTMLInputElement).value,
    ).toBe('Original meeting'),
  )
  await userEvent.clear(screen.getByLabelText('Event title'))
  await userEvent.type(screen.getByLabelText('Event title'), 'Updated meeting')
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByText('Event updated.')).toBeTruthy()
  expect(screen.queryByRole('form', { name: 'Edit event' })).toBeNull()
  expect(await screen.findByText('Updated meeting')).toBeTruthy()
  expect(screen.queryByText('Original meeting')).toBeNull()
  expect(rangeUrls).toHaveLength(2)
  expect(rangeUrls[1]).toBe(rangeUrls[0])
  expect(
    fetcher.mock.calls.filter(([, options]) => options?.method === 'POST'),
  ).toHaveLength(0)
})

it('creates an event and reloads the same visible occurrence range', async () => {
  const calendar = {
    id: 'one',
    name: 'Work',
    type: 'GROUP',
    currentUserRole: 'OWNER',
    color: '#4285F4',
  }
  let created: Record<string, unknown> | undefined
  const occurrenceUrls: string[] = []
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      const url = String(input)
      let body: unknown = [calendar]
      if (url.endsWith('/events') && options?.method === 'POST') {
        created = JSON.parse(String(options.body))
        body = { ...created, id: 'saved-event', version: 0 }
      } else if (url.includes('/occurrences?')) {
        occurrenceUrls.push(url)
        const date = new Date()
        body = created
          ? [
              {
                eventId: 'saved-event',
                calendarId: 'one',
                title: 'Planning session',
                allDay: false,
                gregorianStart: new Date(
                  date.getFullYear(),
                  date.getMonth(),
                  date.getDate(),
                  9,
                ).toISOString(),
                gregorianEnd: new Date(
                  date.getFullYear(),
                  date.getMonth(),
                  date.getDate(),
                  10,
                ).toISOString(),
              },
            ]
          : []
      }
      return new Response(JSON.stringify(body), {
        status: options?.method === 'POST' ? 201 : 200,
        headers: { 'Content-Type': 'application/json' },
      })
    },
  )
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  await userEvent.click(
    await screen.findByRole('button', { name: 'New event' }),
  )
  expect(
    (
      screen.getByRole('button', {
        name: 'Refresh calendars',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  await userEvent.type(screen.getByLabelText('Event title'), 'Planning session')
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByText('Event created.')).toBeTruthy()
  expect(screen.queryByRole('form', { name: 'Create event' })).toBeNull()
  await waitFor(() => expect(occurrenceUrls.length).toBe(2))
  expect(occurrenceUrls[1]).toBe(occurrenceUrls[0])
  expect(await screen.findByText('Planning session')).toBeTruthy()
  expect(created).toMatchObject({
    calendarId: 'one',
    sourceSystem: 'GREGORIAN',
  })
})
