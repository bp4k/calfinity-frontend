// @vitest-environment jsdom
import {
  act,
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

it('BB-05 updates a stored event title and time and reloads its occurrence', async () => {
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
  const date = new Date(
    Date.UTC(sourceDate.year, sourceDate.month - 1, sourceDate.day),
  )
    .toISOString()
    .slice(0, 10)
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
            gregorianStart: `${date}T${stored.sourceStart.time}Z`,
            gregorianEnd: `${date}T${stored.sourceEnd.time}Z`,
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
  fireEvent.change(screen.getByLabelText('Start time'), {
    target: { value: '11:00' },
  })
  fireEvent.change(screen.getByLabelText('End time'), {
    target: { value: '12:00' },
  })
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByText('Event updated.')).toBeTruthy()
  expect(screen.queryByRole('form', { name: 'Edit event' })).toBeNull()
  expect(await screen.findByText('Updated meeting')).toBeTruthy()
  expect(screen.queryByText('Original meeting')).toBeNull()
  expect(stored.sourceStart.time).toBe('11:00:00')
  expect(stored.sourceEnd.time).toBe('12:00:00')
  expect(rangeUrls).toHaveLength(2)
  expect(rangeUrls[1]).toBe(rangeUrls[0])
  expect(
    fetcher.mock.calls.filter(([, options]) => options?.method === 'POST'),
  ).toHaveLength(0)
})

it('BB-03 / BB-04 creates an event and displays it again after reloading', async () => {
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
  const mount = () =>
    render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  const view = mount()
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
  view.unmount()
  mount()
  expect(await screen.findByText('Planning session')).toBeTruthy()
  expect(occurrenceUrls[2]).toBe(occurrenceUrls[0])
  expect(
    fetcher.mock.calls.filter(([, options]) => options?.method === 'POST'),
  ).toHaveLength(1)
})

function deletionSetup(role = 'OWNER') {
  const date = new Date()
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 9)
  const end = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 10)
  const calendar = {
    id: 'one',
    name: 'Work',
    type: 'GROUP',
    currentUserRole: role,
    color: '#4285F4',
  }
  const occurrence = {
    eventId: 'delete-me',
    calendarId: 'one',
    title: 'Meeting to delete',
    allDay: false,
    gregorianStart: start.toISOString(),
    gregorianEnd: end.toISOString(),
  }
  let deleted = false
  const fetcher = vi.fn(
    async (input: RequestInfo | URL, options?: RequestInit) => {
      if (options?.method === 'DELETE') {
        deleted = true
        return new Response(null, { status: 204 })
      }
      const body = String(input).includes('/occurrences?')
        ? deleted
          ? []
          : [occurrence]
        : [calendar]
      return new Response(JSON.stringify(body), {
        headers: { 'Content-Type': 'application/json' },
      })
    },
  )
  vi.stubGlobal('fetch', fetcher)
  const mount = () =>
    render(<CalendarWorkspace accessToken="token" onLogin={vi.fn()} />)
  return { fetcher, view: mount(), mount }
}

// BB-06: delete, reload the workspace, and verify the event stays absent.
it.each(['OWNER', 'EDITOR'])(
  'BB-06: %s deletes only after confirmation and the event stays absent after reload',
  async (role) => {
    const { fetcher, view, mount } = deletionSetup(role)
    fireEvent.click((await screen.findAllByText('Meeting to delete'))[0])
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    expect(
      fetcher.mock.calls.filter(([, options]) => options?.method === 'DELETE'),
    ).toHaveLength(0)
    await userEvent.click(screen.getByRole('button', { name: 'Keep event' }))
    expect(screen.queryByLabelText('Delete event confirmation')).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    // The dialog is exposed once its focus handling settles after the last one closed.
    await userEvent.click(
      await screen.findByRole('button', { name: 'Confirm delete event' }),
    )
    expect(await screen.findByText('Event deleted.')).toBeTruthy()
    await screen.findByText('No events in this range.')
    expect(screen.queryByText('Meeting to delete')).toBeNull()
    const requests = fetcher.mock.calls.filter(
      ([, options]) => options?.method === 'DELETE',
    )
    expect(requests).toHaveLength(1)
    expect(requests[0][0]).toBe('/api/v1/events/delete-me')
    expect(new Headers(requests[0][1]?.headers).get('Authorization')).toBe(
      'Bearer token',
    )
    const ranges = fetcher.mock.calls.filter(([url]) =>
      String(url).includes('/occurrences?'),
    )
    expect(ranges).toHaveLength(2)
    expect(ranges[1][0]).toBe(ranges[0][0])
    view.unmount()
    mount()
    await screen.findByText('No events in this range.')
    expect(screen.queryByText('Meeting to delete')).toBeNull()
  },
)

it('does not offer event deletion to viewers', async () => {
  const { fetcher } = deletionSetup('VIEWER')
  fireEvent.click((await screen.findAllByText('Meeting to delete'))[0])
  expect(screen.queryByRole('button', { name: 'Delete event' })).toBeNull()
  expect(
    fetcher.mock.calls.filter(([, options]) => options?.method === 'DELETE'),
  ).toHaveLength(0)
})

it.each([401, 403, 404, 409, 500, 'network'])(
  'does not report deletion success after failure %s',
  async (status) => {
    const { fetcher } = deletionSetup()
    fireEvent.click((await screen.findAllByText('Meeting to delete'))[0])
    await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
    if (status === 'network')
      fetcher.mockRejectedValueOnce(new TypeError('Network failed'))
    else
      fetcher.mockResolvedValueOnce(
        new Response(JSON.stringify({}), {
          status: Number(status),
          headers: { 'Content-Type': 'application/json' },
        }),
      )
    await userEvent.click(
      screen.getByRole('button', { name: 'Confirm delete event' }),
    )
    await screen.findByRole('alert')
    expect(screen.queryByText('Event deleted.')).toBeNull()
    expect(
      fetcher.mock.calls.filter(([, options]) => options?.method === 'DELETE'),
    ).toHaveLength(1)
    if (status === 401 || status === 403 || status === 404) {
      expect(
        (
          screen.getByRole('button', {
            name: 'Confirm delete event',
          }) as HTMLButtonElement
        ).disabled,
      ).toBe(true)
      expect(
        screen.getByRole('button', {
          name:
            status === 401 ? 'Sign in again' : 'Refresh calendars to continue',
        }),
      ).toBeTruthy()
    } else {
      expect(screen.getAllByText('Meeting to delete').length).toBeGreaterThan(0)
    }
  },
)

it('prevents duplicate deletes and aborts pending deletion when the workspace unmounts', async () => {
  const { fetcher, view } = deletionSetup()
  fireEvent.click((await screen.findAllByText('Meeting to delete'))[0])
  await userEvent.click(screen.getByRole('button', { name: 'Delete event' }))
  let finish!: (response: Response) => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  const confirm = screen.getByRole('button', { name: 'Confirm delete event' })
  fireEvent.click(confirm)
  fireEvent.click(confirm)
  await waitFor(() =>
    expect(
      fetcher.mock.calls.filter(([, options]) => options?.method === 'DELETE'),
    ).toHaveLength(1),
  )
  const request = fetcher.mock.calls.find(
    ([, options]) => options?.method === 'DELETE',
  )!
  expect(
    (screen.getByRole('button', { name: 'Keep event' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  view.unmount()
  expect(request[1]?.signal?.aborted).toBe(true)
  await act(async () => finish(new Response(null, { status: 204 })))
  expect(screen.queryByText('Event deleted.')).toBeNull()
})
