// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import CalendarWorkspace from './CalendarWorkspace'

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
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
  await waitFor(() => expect(occurrenceUrls.length).toBe(2))
  expect(occurrenceUrls[1]).toBe(occurrenceUrls[0])
  expect(await screen.findByText('Planning session')).toBeTruthy()
  expect(created).toMatchObject({
    calendarId: 'one',
    sourceSystem: 'GREGORIAN',
  })
})
