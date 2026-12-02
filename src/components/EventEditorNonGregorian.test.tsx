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
import type { CalendarSystem } from '../lib/api/events'
const calendar = {
  id: 'cal',
  name: 'Cultural dates',
  color: '#4285F4',
  type: 'GROUP' as const,
  currentUserRole: 'OWNER' as const,
}
const fetcher = vi.fn()
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount(eventId?: string) {
  const callbacks = {
    onCreated: vi.fn(),
    onCancel: vi.fn(),
    onSessionExpired: vi.fn(),
    onRefreshCalendars: vi.fn(),
  }
  return {
    ...render(
      <EventEditor
        calendar={calendar}
        accessToken="token"
        eventId={eventId}
        {...callbacks}
      />,
    ),
    ...callbacks,
  }
}
function date(label: string, year: number, month: number, day: number) {
  fireEvent.change(screen.getByLabelText(`${label} year`), {
    target: { value: String(year) },
  })
  fireEvent.change(screen.getByLabelText(`${label} month`), {
    target: { value: String(month) },
  })
  fireEvent.change(screen.getByLabelText(`${label} day`), {
    target: { value: String(day) },
  })
}
beforeEach(() => vi.stubGlobal('fetch', fetcher))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
it.each(['HIJRI', 'MALAYALAM'] as const)(
  'creates and previews a %s source-month series without Gregorian reinterpretation',
  async (sourceSystem) => {
    const sourceStart = {
      year: sourceSystem === 'HIJRI' ? 1445 : 1201,
      month: sourceSystem === 'HIJRI' ? 9 : 12,
      day: sourceSystem === 'HIJRI' ? 30 : 32,
    }
    const occurrence = {
      sourceSystem,
      sourceDate: sourceStart,
      allDay: true,
      gregorianStart: '2026-08-17T00:00:00Z',
      gregorianEnd: '2026-08-18T00:00:00Z',
    }
    fetcher
      .mockResolvedValueOnce(json([occurrence]))
      .mockResolvedValueOnce(json({ id: 'saved', sourceSystem }, 201))
    const view = mount()
    await userEvent.type(screen.getByLabelText('Event title'), 'Festival')
    await userEvent.selectOptions(
      screen.getByLabelText('Calendar system'),
      sourceSystem,
    )
    await userEvent.click(screen.getByLabelText('All-day event'))
    date('Start date', sourceStart.year, sourceStart.month, sourceStart.day)
    await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'MONTHLY')
    date(
      'Repeat until (inclusive)',
      sourceStart.year + 1,
      sourceStart.month,
      sourceStart.day,
    )
    await userEvent.click(
      screen.getByRole('button', { name: 'Preview recurrence' }),
    )
    await screen.findByLabelText('Recurrence preview')
    expect(screen.getByLabelText('Recurrence preview').textContent).toContain(
      `${sourceStart.year}-${String(sourceStart.month).padStart(2, '0')}-${sourceStart.day}`,
    )
    const preview = JSON.parse(fetcher.mock.calls[0][1].body)
    expect(preview).toMatchObject({
      sourceSystem,
      sourceStart,
      sourceEnd: sourceStart,
      recurrence: {
        frequency: 'MONTHLY',
        endDate: { ...sourceStart, year: sourceStart.year + 1 },
      },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    await waitFor(() => expect(view.onCreated).toHaveBeenCalled())
    const saved = JSON.parse(fetcher.mock.calls[1][1].body)
    expect(saved).toMatchObject({
      sourceSystem,
      sourceStart,
      recurrence: preview.recurrence,
    })
    expect(saved.sourceEnd).toBeUndefined()
  },
)
it.each(['HIJRI', 'MALAYALAM'] as const)(
  'loads and edits %s source fields and the complete saved series',
  async (sourceSystem: CalendarSystem) => {
    const original = {
      id: 'event',
      calendarId: 'cal',
      title: 'Original',
      version: 7,
      sourceSystem,
      allDay: false,
      timeZone: 'Asia/Kolkata',
      sourceStart: {
        year: sourceSystem === 'HIJRI' ? 1445 : 1202,
        month: 1,
        day: 1,
        time: '09:00:00',
      },
      sourceEnd: null,
      recurrence: { frequency: 'MONTHLY', interval: 2, occurrenceCount: 3 },
    }
    fetcher
      .mockResolvedValueOnce(json(original))
      .mockResolvedValueOnce(json({ ...original, title: 'Updated' }))
    const view = mount('event')
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Event title') as HTMLInputElement).value,
      ).toBe('Original'),
    )
    expect(
      (screen.getByLabelText('Calendar system') as HTMLSelectElement).value,
    ).toBe(sourceSystem)
    expect(
      (screen.getByLabelText('Start date year') as HTMLInputElement).value,
    ).toBe(String(original.sourceStart.year))
    await userEvent.clear(screen.getByLabelText('Event title'))
    await userEvent.type(screen.getByLabelText('Event title'), 'Updated')
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    await waitFor(() => expect(view.onCreated).toHaveBeenCalled())
    expect(fetcher.mock.calls[1][1].method).toBe('PUT')
    expect(JSON.parse(fetcher.mock.calls[1][1].body)).toMatchObject({
      version: 7,
      sourceSystem,
      sourceStart: original.sourceStart,
      recurrence: original.recurrence,
    })
  },
)
it('clears dates and invalidates a pending preview when the source calendar changes', async () => {
  let finish!: (response: Response) => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  mount()
  await userEvent.type(screen.getByLabelText('Event title'), 'Plans')
  await userEvent.selectOptions(screen.getByLabelText('Repeat'), 'MONTHLY')
  await userEvent.click(
    screen.getByRole('button', { name: 'Preview recurrence' }),
  )
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  await userEvent.selectOptions(
    screen.getByLabelText('Calendar system'),
    'HIJRI',
  )
  expect(signal.aborted).toBe(true)
  expect(
    (screen.getByLabelText('Start date year') as HTMLInputElement).value,
  ).toBe('')
  expect(
    (screen.getByLabelText('End date year') as HTMLInputElement).value,
  ).toBe('')
  await act(async () => finish(json([])))
  expect(screen.queryByLabelText('Recurrence preview')).toBeNull()
})
it('preserves an invalid source date and displays server field validation', async () => {
  fetcher.mockResolvedValueOnce(
    json(
      {
        fieldErrors: {
          sourceStart: 'This Umm al-Qura month has only 29 days.',
        },
      },
      400,
    ),
  )
  mount()
  await userEvent.type(screen.getByLabelText('Event title'), 'Holiday')
  await userEvent.selectOptions(
    screen.getByLabelText('Calendar system'),
    'HIJRI',
  )
  await userEvent.click(screen.getByLabelText('All-day event'))
  date('Start date', 1445, 2, 30)
  await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
  await screen.findByText('This Umm al-Qura month has only 29 days.')
  expect(
    (screen.getByLabelText('Start date day') as HTMLInputElement).value,
  ).toBe('30')
})
