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
import { chooseOption, selectedOption } from '../test-utils/fluent'

const REPEAT_LABELS: Record<string, string> = {
  '': 'Does not repeat',
  DAILY: 'Daily',
  WEEKLY: 'Weekly',
  SELECTED_DAYS: 'Selected weekdays',
  MONTHLY: 'Monthly',
  YEARLY: 'Yearly',
}
const SYSTEM_LABELS: Record<string, string> = {
  HIJRI: 'Hijri (Umm al-Qura)',
  MALAYALAM: 'Malayalam (Kollam)',
}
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

it('BB-07 blocks a blank title with otherwise valid fields', async () => {
  mount()
  await fill()
  await userEvent.clear(screen.getByLabelText('Event title'))
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(await screen.findByRole('alert')).toBeTruthy()
  expect(
    screen.getByLabelText('Event title').getAttribute('aria-invalid'),
  ).toBe('true')
  expect(fetcher).not.toHaveBeenCalled()
})

it.each([
  ['BB-08', '08:00'],
  ['BB-09', '09:00'],
])('%s blocks a timed event ending at %s', async (_caseId, endTime) => {
  mount()
  await fill()
  fireEvent.change(screen.getByLabelText('End time'), {
    target: { value: endTime },
  })

  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))

  expect(await screen.findByText(/end.*after.*start/i)).toBeTruthy()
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

it('BB-16 keeps the draft after a network failure and reports success only after retry', async () => {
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
  expect(view.onCreated).not.toHaveBeenCalled()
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
  'loads %s source dates without converting them',
  async (sourceSystem) => {
    fetcher.mockResolvedValueOnce(json({ ...storedEvent, sourceSystem }))
    mount('OWNER', storedEvent.id)
    await waitFor(() =>
      expect(selectedOption('Calendar system')).toBe(
        SYSTEM_LABELS[sourceSystem],
      ),
    )
    expect(
      (screen.getByRole('button', { name: 'Save event' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
    expect(fetcher).toHaveBeenCalledOnce()
  },
)

it('does not fetch an event for a viewer', () => {
  mount('VIEWER', storedEvent.id)
  expect(fetcher).not.toHaveBeenCalled()
})

it.each(['DAILY', 'WEEKLY', 'SELECTED_DAYS', 'MONTHLY', 'YEARLY'])(
  'previews and saves the same %s rule without saving during preview',
  async (frequency) => {
    const occurrences = [
      {
        gregorianStart: '2026-11-30T14:00:00Z',
        gregorianEnd: '2026-11-30T15:00:00Z',
        allDay: false,
      },
    ]
    fetcher
      .mockResolvedValueOnce(json(occurrences))
      .mockResolvedValueOnce(json(storedEvent, 201))
    const view = mount()
    await fill()
    await chooseOption('Repeat', REPEAT_LABELS[frequency])
    if (frequency === 'SELECTED_DAYS')
      await userEvent.click(screen.getByLabelText('Monday'))
    fireEvent.change(screen.getByLabelText('Occurrence count'), {
      target: { value: '3' },
    })
    fireEvent.change(screen.getByLabelText('Repeat until (inclusive)'), {
      target: { value: '2026-12-14' },
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Preview recurrence' }),
    )
    expect(await screen.findByLabelText('Recurrence preview')).toBeTruthy()
    const [url, options] = fetcher.mock.calls[0]
    expect(url).toBe('/api/v1/events/recurrence/preview')
    expect(options.method).toBe('POST')
    expect(options.headers.get('Authorization')).toBe('Bearer token')
    const previewBody = JSON.parse(options.body)
    expect(previewBody.recurrence).toEqual({
      frequency,
      interval: 1,
      occurrenceCount: 3,
      endDate: { year: 2026, month: 12, day: 14 },
      ...(frequency === 'SELECTED_DAYS' && { daysOfWeek: ['MONDAY'] }),
    })
    expect(view.onCreated).not.toHaveBeenCalled()
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    await waitFor(() => expect(view.onCreated).toHaveBeenCalledOnce())
    expect(JSON.parse(fetcher.mock.calls[1][1].body).recurrence).toEqual(
      previewBody.recurrence,
    )
  },
)

// BB-10 / BB-19: inclusive end dates, including the starting date, go unchanged to the backend.
it('supports an end-date-only rule and previews an optional all-day end as one day', async () => {
  fetcher.mockResolvedValueOnce(
    json([
      {
        gregorianStart: '2027-04-05T00:00:00Z',
        gregorianEnd: '2027-04-06T00:00:00Z',
        allDay: true,
      },
    ]),
  )
  mount()
  await fill()
  await userEvent.click(screen.getByLabelText('All-day event'))
  fireEvent.change(screen.getByLabelText('Start date'), {
    target: { value: '2027-04-05' },
  })
  fireEvent.change(screen.getByLabelText('End date (exclusive)'), {
    target: { value: '' },
  })
  await chooseOption('Repeat', 'Daily')
  fireEvent.change(screen.getByLabelText('Occurrence count'), {
    target: { value: '' },
  })
  fireEvent.change(screen.getByLabelText('Repeat until (inclusive)'), {
    target: { value: '2027-04-05' },
  })
  await userEvent.click(
    screen.getByRole('button', { name: 'Preview recurrence' }),
  )
  expect(
    await screen.findByText('2027-04-05 to 2027-04-06 (exclusive)'),
  ).toBeTruthy()
  const body = JSON.parse(fetcher.mock.calls[0][1].body)
  expect(body.timeZone).toBe('UTC')
  expect(body.sourceEnd).toEqual(body.sourceStart)
  expect(body.recurrence).toEqual({
    frequency: 'DAILY',
    interval: 1,
    endDate: { year: 2027, month: 4, day: 5 },
  })
})

it.each([false, true])(
  'edits a saved series with its version, removing recurrence: %s',
  async (remove) => {
    const recurrence = {
      frequency: 'SELECTED_DAYS',
      interval: 2,
      daysOfWeek: ['MONDAY', 'FRIDAY'],
      occurrenceCount: 8,
      endDate: { year: 2027, month: 4, day: 19 },
    }
    fetcher
      .mockResolvedValueOnce(json({ ...storedEvent, recurrence }))
      .mockResolvedValueOnce(json(storedEvent))
    const view = mount('EDITOR', storedEvent.id)
    expect(
      await screen.findByText('Changes apply to the entire recurring series.'),
    ).toBeTruthy()
    expect(selectedOption('Repeat')).toBe('Selected weekdays')
    expect(screen.getByLabelText('Friday').getAttribute('aria-pressed')).toBe(
      'true',
    )
    if (remove) await chooseOption('Repeat', 'Does not repeat')
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    await waitFor(() => expect(view.onCreated).toHaveBeenCalledOnce())
    const body = JSON.parse(fetcher.mock.calls[1][1].body)
    expect(body.recurrence).toEqual(remove ? undefined : recurrence)
    expect(body.version).toBe(7)
    expect(body.sourceStart).toEqual(storedEvent.sourceStart)
  },
)

it('rejects invalid recurrence before preview or save (BB-11)', async () => {
  mount()
  await fill()
  await chooseOption('Repeat', 'Weekly')
  fireEvent.change(screen.getByLabelText('Repeat until (inclusive)'), {
    target: { value: '2026-11-29' },
  })
  await userEvent.click(
    screen.getByRole('button', { name: 'Preview recurrence' }),
  )
  expect(
    await screen.findByText(/Repeat until must be a valid date/),
  ).toBeTruthy()
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  expect(fetcher).not.toHaveBeenCalled()
})

it('cancels preview on draft change and unmount, ignoring late responses', async () => {
  let resolve!: (value: Response) => void
  fetcher.mockImplementation(
    () =>
      new Promise<Response>((done) => {
        resolve = done
      }),
  )
  const view = mount()
  await fill()
  await chooseOption('Repeat', 'Weekly')
  await userEvent.click(
    screen.getByRole('button', { name: 'Preview recurrence' }),
  )
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  fireEvent.change(screen.getByLabelText('Repeat interval'), {
    target: { value: '2' },
  })
  expect(signal.aborted).toBe(true)
  await act(async () =>
    resolve(
      json([
        {
          gregorianStart: '2027-04-05T00:00:00Z',
          gregorianEnd: '2027-04-06T00:00:00Z',
          allDay: true,
        },
      ]),
    ),
  )
  expect(screen.queryByLabelText('Recurrence preview')).toBeNull()
  await userEvent.click(
    screen.getByRole('button', { name: 'Preview recurrence' }),
  )
  const second = fetcher.mock.calls[1][1].signal as AbortSignal
  view.unmount()
  expect(second.aborted).toBe(true)
})

it.each([400, 401, 503])(
  'shows preview failures without saving or dropping the draft (HTTP %s)',
  async (status) => {
    fetcher.mockResolvedValue(json({ message: 'Preview rejected' }, status))
    const view = mount()
    await fill()
    await chooseOption('Repeat', 'Weekly')
    await userEvent.click(
      screen.getByRole('button', { name: 'Preview recurrence' }),
    )
    expect(await screen.findByText('Preview rejected')).toBeTruthy()
    expect(
      (screen.getByLabelText('Event title') as HTMLInputElement).value,
    ).toBe('  Design review  ')
    expect(view.onCreated).not.toHaveBeenCalled()
    expect(fetcher).toHaveBeenCalledOnce()
    expect(view.onSessionExpired).toHaveBeenCalledTimes(status === 401 ? 1 : 0)
  },
)
