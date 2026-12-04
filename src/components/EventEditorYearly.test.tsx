// @vitest-environment jsdom
import {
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
const fetcher = vi.fn()
const calendar = {
  id: 'calendar',
  name: 'Annual dates',
  type: 'GROUP' as const,
  currentUserRole: 'OWNER' as const,
  color: '#4285F4',
}
function json(value: unknown) {
  return new Response(JSON.stringify(value), {
    headers: { 'Content-Type': 'application/json' },
  })
}
beforeEach(() => vi.stubGlobal('fetch', fetcher))
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
it.each(['GREGORIAN', 'HIJRI', 'MALAYALAM'] as const)(
  'loads, previews, and saves a %s yearly series without changing its source fields',
  async (sourceSystem) => {
    const year =
      sourceSystem === 'GREGORIAN'
        ? 2025
        : sourceSystem === 'HIJRI'
          ? 1445
          : 1201
    const original = {
      id: 'annual',
      calendarId: 'calendar',
      title: 'New year',
      version: 3,
      sourceSystem,
      allDay: true,
      sourceStart: { year, month: 1, day: 1 },
      sourceEnd: null,
      recurrence: { frequency: 'YEARLY', interval: 1, occurrenceCount: 3 },
    }
    fetcher
      .mockResolvedValueOnce(json(original))
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json(original))
    const onCreated = vi.fn()
    render(
      <EventEditor
        calendar={calendar}
        accessToken="token"
        eventId="annual"
        onCreated={onCreated}
        onCancel={vi.fn()}
        onSessionExpired={vi.fn()}
        onRefreshCalendars={vi.fn()}
      />,
    )
    await waitFor(() =>
      expect(
        (screen.getByLabelText('Event title') as HTMLInputElement).value,
      ).toBe('New year'),
    )
    await chooseOption('Repeat', 'Yearly')
    expect(selectedOption('Repeat')).toContain('Yearly')
    expect(
      screen.getByLabelText('Repeat interval').getAttribute('aria-describedby'),
    ).toBeTruthy()
    expect(
      screen.getByText('Interval in years of the selected calendar'),
    ).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Repeat interval'), {
      target: { value: '2' },
    })
    await userEvent.click(
      screen.getByRole('button', { name: 'Preview recurrence' }),
    )
    await screen.findByLabelText('Recurrence preview')
    const preview = JSON.parse(fetcher.mock.calls[1][1].body)
    expect(preview).toMatchObject({
      sourceSystem,
      sourceStart: original.sourceStart,
      recurrence: { frequency: 'YEARLY', interval: 2, occurrenceCount: 3 },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Save event' }))
    await waitFor(() => expect(onCreated).toHaveBeenCalled())
    expect(JSON.parse(fetcher.mock.calls[2][1].body)).toMatchObject({
      sourceSystem,
      sourceStart: original.sourceStart,
      version: 3,
      recurrence: preview.recurrence,
    })
  },
)

/**
 * Interval-unit decisions are nested single-condition ternaries.
 * IU1 pair U1/U2: yearly true/false; IU2 pair U2/U3: monthly true/false
 * while yearly stays false; IU3 pair U3/U4: daily true/false while both
 * prior predicates stay false. U5 verifies the other weekly fallback.
 */
it.each([
  ['U1', 'YEARLY', 'Yearly', 'Interval in years of the selected calendar'],
  ['U2', 'MONTHLY', 'Monthly', 'Interval in months of the selected calendar'],
  ['U3', 'DAILY', 'Daily', 'Interval in days'],
  ['U4', 'WEEKLY', 'Weekly', 'Interval in weeks'],
  ['U5', 'SELECTED_DAYS', 'Selected weekdays', 'Interval in weeks'],
])(
  'MC/DC %s: %s describes the interval unit',
  async (_id, frequency, label, unit) => {
    fetcher.mockResolvedValueOnce(
      json({
        id: 'annual',
        calendarId: 'calendar',
        title: 'Unit decisions',
        version: 1,
        sourceSystem: 'GREGORIAN',
        allDay: true,
        sourceStart: { year: 2024, month: 1, day: 1 },
        sourceEnd: null,
        recurrence: { frequency, interval: 1, occurrenceCount: 2 },
      }),
    )
    render(
      <EventEditor
        calendar={calendar}
        accessToken="token"
        eventId="annual"
        onCreated={vi.fn()}
        onCancel={vi.fn()}
        onSessionExpired={vi.fn()}
        onRefreshCalendars={vi.fn()}
      />,
    )
    await screen.findByDisplayValue('Unit decisions')
    expect(selectedOption('Repeat')).toContain(label)
    const input = screen.getByLabelText('Repeat interval')
    const descriptionId = input.getAttribute('aria-describedby')
    expect(descriptionId).toBeTruthy()
    expect(document.getElementById(descriptionId!)).toHaveProperty(
      'textContent',
      unit,
    )
  },
)
