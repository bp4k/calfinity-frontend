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
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import EventEditor from './EventEditor'
import type { Calendar } from '../lib/api/calendars'

const calendar: Calendar = {
  id: 'calendar-1',
  name: 'Family',
  color: '#4285F4',
  type: 'GROUP',
  currentUserRole: 'OWNER',
}
const fetcher = vi.fn()
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount(role: Calendar['currentUserRole'] = 'OWNER', eventId?: string) {
  const callbacks = {
    onCreated: vi.fn(),
    onCancel: vi.fn(),
    onSessionExpired: vi.fn(),
    onRefreshCalendars: vi.fn(),
  }
  return {
    ...render(
      <EventEditor
        calendar={{ ...calendar, currentUserRole: role }}
        accessToken="token"
        eventId={eventId}
        {...callbacks}
      />,
    ),
    ...callbacks,
  }
}
async function fill() {
  await userEvent.type(
    screen.getByLabelText('Event title'),
    '  Design review  ',
  )
  for (const [label, value] of Object.entries({
    'Start date': '2026-11-30',
    'End date': '2026-11-30',
    'Start time': '09:00',
    'End time': '10:00',
    'Time zone': 'America/New_York',
  })) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
}
beforeEach(() => vi.stubGlobal('fetch', fetcher))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('saves a timed event with the selected calendar and bearer token', async () => {
  const saved = { id: 'event-1', title: 'Design review', version: 0 }
  fetcher.mockResolvedValue(json(saved, 201))
  const view = mount('EDITOR')
  await fill()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await waitFor(() => expect(view.onCreated).toHaveBeenCalledWith(saved))
  const [url, options] = fetcher.mock.calls[0]
  expect(url).toBe('/api/v1/events')
  expect(options.method).toBe('POST')
  expect(options.headers.get('Authorization')).toBe('Bearer token')
  expect(JSON.parse(options.body)).toMatchObject({
    calendarId: calendar.id,
    title: 'Design review',
    allDay: false,
    timeZone: 'America/New_York',
    sourceSystem: 'GREGORIAN',
    sourceStart: { year: 2026, month: 11, day: 30, time: '09:00:00' },
  })
})

it('saves all-day dates with an exclusive end and no time fields', async () => {
  fetcher.mockResolvedValue(json({ id: 'all-day' }, 201))
  mount()
  await fill()
  await userEvent.click(screen.getByLabelText('All-day event'))
  expect(screen.queryByLabelText('Start time')).toBeNull()
  expect(screen.queryByLabelText('Time zone')).toBeNull()
  expect(
    (screen.getByLabelText('End date (exclusive)') as HTMLInputElement).value,
  ).toBe('2026-12-01')
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
  const body = JSON.parse(fetcher.mock.calls[0][1].body)
  expect(body.sourceEnd).toEqual({ year: 2026, month: 12, day: 1 })
  expect(body.sourceStart.time).toBeUndefined()
  expect(body.timeZone).toBeUndefined()
})

it('validates fields before making requests', async () => {
  mount()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(
    screen.getByLabelText('Event title').getAttribute('aria-invalid'),
  ).toBe('true')
  expect(fetcher).not.toHaveBeenCalled()
})

it('keeps values and shows backend field errors for rejected dates', async () => {
  fetcher.mockResolvedValue(
    json(
      {
        code: 'INVALID_EVENT',
        message: 'Invalid input',
        fieldErrors: {
          sourceStart: 'This time is skipped by daylight saving.',
        },
      },
      400,
    ),
  )
  mount()
  await fill()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(
    await screen.findByText('This time is skipped by daylight saving.'),
  ).toBeTruthy()
  expect((screen.getByLabelText('Event title') as HTMLInputElement).value).toBe(
    '  Design review  ',
  )
  expect(screen.getByLabelText('Start date').getAttribute('aria-invalid')).toBe(
    'true',
  )
})

it.each([403, 404])(
  'blocks further saves after access changes (HTTP %s)',
  async (status) => {
    fetcher.mockResolvedValue(json({}, status))
    const view = mount()
    await fill()
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    const refresh = await screen.findByRole('button', {
      name: 'Refresh calendars',
    })
    expect(
      (screen.getByRole('button', { name: 'Save event' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    await userEvent.click(refresh)
    expect(view.onRefreshCalendars).toHaveBeenCalledOnce()
  },
)

it('notifies the workspace about an expired session', async () => {
  fetcher.mockResolvedValue(json({}, 401))
  const view = mount()
  await fill()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await waitFor(() => expect(view.onSessionExpired).toHaveBeenCalledOnce())
  expect(
    (screen.getByRole('button', { name: 'Save event' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
})

it('keeps the draft after a network failure and allows an explicit retry', async () => {
  fetcher
    .mockRejectedValueOnce(new TypeError('Network failed'))
    .mockResolvedValueOnce(json({ id: 'saved' }, 201))
  const view = mount()
  await fill()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(
    await screen.findByText(/Your event details are still here/),
  ).toBeTruthy()
  expect(fetcher).toHaveBeenCalledOnce()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await waitFor(() => expect(view.onCreated).toHaveBeenCalledOnce())
})

it('prevents duplicate submissions and aborts the request when unmounted', async () => {
  let resolve!: (response: Response) => void
  fetcher.mockReturnValue(
    new Promise<Response>((done) => {
      resolve = done
    }),
  )
  const view = mount()
  await fill()
  const form = screen.getByRole('form', { name: 'Create event' })
  fireEvent.submit(form)
  fireEvent.submit(form)
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => resolve(json({ id: 'late' }, 201)))
  expect(view.onCreated).not.toHaveBeenCalled()
})

it('requires confirmation before discarding a changed draft', async () => {
  const view = mount()
  await fill()
  await userEvent.click(screen.getByRole('button', { name: 'Cancel event' }))
  expect(view.onCancel).not.toHaveBeenCalled()
  await userEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
  expect((screen.getByLabelText('Event title') as HTMLInputElement).value).toBe(
    '  Design review  ',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Cancel event' }))
  await userEvent.click(screen.getByRole('button', { name: 'Discard event' }))
  expect(view.onCancel).toHaveBeenCalledOnce()
  expect(fetcher).not.toHaveBeenCalled()
})

it('does not offer an editor or send requests for a viewer', () => {
  mount('VIEWER')
  expect(screen.queryByRole('form')).toBeNull()
  expect(fetcher).not.toHaveBeenCalled()
})

const storedEvent = {
  id: 'event-1',
  calendarId: calendar.id,
  title: 'Original event',
  description: 'Original description',
  location: 'Library',
  version: 7,
  allDay: false,
  sourceSystem: 'GREGORIAN',
  timeZone: 'Asia/Kolkata',
  sourceStart: { year: 2026, month: 11, day: 30, time: '09:00:30.123456' },
  sourceEnd: { year: 2026, month: 11, day: 30, time: '10:00:45' },
}

it('loads original source dates and saves an edit with its version and full time precision', async () => {
  fetcher
    .mockResolvedValueOnce(json(storedEvent))
    .mockResolvedValueOnce(json({ ...storedEvent, version: 8 }))
  const view = mount('EDITOR', storedEvent.id)
  await waitFor(() =>
    expect(
      (screen.getByLabelText('Event title') as HTMLInputElement).value,
    ).toBe('Original event'),
  )
  expect((screen.getByLabelText('Start time') as HTMLInputElement).value).toBe(
    '09:00:30.123456',
  )
  expect((screen.getByLabelText('Time zone') as HTMLInputElement).value).toBe(
    'Asia/Kolkata',
  )
  await userEvent.clear(screen.getByLabelText('Event title'))
  await userEvent.type(screen.getByLabelText('Event title'), 'Updated event')
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await waitFor(() => expect(view.onCreated).toHaveBeenCalledOnce())
  const [url, options] = fetcher.mock.calls[1]
  expect(url).toBe('/api/v1/events/event-1')
  expect(options.method).toBe('PUT')
  expect(JSON.parse(options.body)).toEqual({
    calendarId: calendar.id,
    title: 'Updated event',
    description: storedEvent.description,
    location: storedEvent.location,
    allDay: false,
    sourceSystem: 'GREGORIAN',
    timeZone: storedEvent.timeZone,
    sourceStart: storedEvent.sourceStart,
    sourceEnd: storedEvent.sourceEnd,
    version: 7,
  })
  expect(options.headers.get('Authorization')).toBe('Bearer token')
})

it('keeps a stale edit and blocks resubmission rather than overwriting another change', async () => {
  fetcher
    .mockResolvedValueOnce(json(storedEvent))
    .mockResolvedValueOnce(json({ code: 'EVENT_CONFLICT' }, 409))
  const view = mount('OWNER', storedEvent.id)
  await waitFor(() =>
    expect(
      (screen.getByLabelText('Event title') as HTMLInputElement).value,
    ).toBe('Original event'),
  )
  await userEvent.type(screen.getByLabelText('Event title'), ' draft')
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByText(/changed while you were editing/)).toBeTruthy()
  expect((screen.getByLabelText('Event title') as HTMLInputElement).value).toBe(
    'Original event draft',
  )
  expect(
    (screen.getByRole('button', { name: 'Save event' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
  expect(view.onCreated).not.toHaveBeenCalled()
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Cancel event' }))
  expect(await screen.findByLabelText('Discard event changes')).toBeTruthy()
})

it('retries failed loading and preserves date-only optional ends', async () => {
  fetcher
    .mockRejectedValueOnce(new TypeError('Network failed'))
    .mockResolvedValueOnce(
      json({
        ...storedEvent,
        allDay: true,
        sourceStart: { year: 2026, month: 11, day: 30 },
        sourceEnd: null,
        timeZone: null,
      }),
    )
  mount('OWNER', storedEvent.id)
  await userEvent.click(
    await screen.findByRole('button', { name: 'Retry loading event' }),
  )
  await waitFor(() =>
    expect(
      (screen.getByLabelText('Event title') as HTMLInputElement).value,
    ).toBe('Original event'),
  )
  expect(
    (screen.getByLabelText('End date (exclusive)') as HTMLInputElement).value,
  ).toBe('')
  expect(screen.queryByLabelText('Start time')).toBeNull()
})

it.each(['HIJRI', 'MALAYALAM'])(
  'blocks editing unsupported %s definitions without converting them',
  async (sourceSystem) => {
    fetcher.mockResolvedValueOnce(json({ ...storedEvent, sourceSystem }))
    mount('OWNER', storedEvent.id)
    expect(
      await screen.findByText(/Only one-time Gregorian events/),
    ).toBeTruthy()
    expect(
      (screen.getByRole('button', { name: 'Save event' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect(fetcher).toHaveBeenCalledOnce()
  },
)

it('does not fetch an event for a viewer', () => {
  mount('VIEWER', storedEvent.id)
  expect(fetcher).not.toHaveBeenCalled()
})
