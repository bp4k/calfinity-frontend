import { expect, it } from 'vitest'
import { eventRequest } from './event-form'
import type { EventDraft } from './event-form'

const draft: EventDraft = {
  title: '  Meeting  ',
  description: '',
  location: ' Library ',
  allDay: false,
  startDate: '2026-11-30',
  startTime: '09:00',
  endDate: '2026-11-30',
  endTime: '10:00',
  timeZone: 'America/New_York',
}

it('builds source-calendar fields without converting wall-clock time to UTC', () => {
  const { request, errors } = eventRequest(draft, 'calendar-1')
  expect(errors).toEqual({})
  expect(request).toEqual({
    calendarId: 'calendar-1',
    title: 'Meeting',
    description: undefined,
    location: 'Library',
    allDay: false,
    sourceSystem: 'GREGORIAN',
    timeZone: 'America/New_York',
    sourceStart: { year: 2026, month: 11, day: 30, time: '09:00:00' },
    sourceEnd: { year: 2026, month: 11, day: 30, time: '10:00:00' },
  })
})

it('omits clock times and time zone for all-day dates and supports an absent end', () => {
  const { request, errors } = eventRequest(
    { ...draft, allDay: true, endDate: '' },
    'one',
  )
  expect(errors).toEqual({})
  expect(request.sourceStart).toEqual({ year: 2026, month: 11, day: 30 })
  expect(request.sourceEnd).toBeUndefined()
  expect(request.timeZone).toBeUndefined()
})

it.each([
  [{ title: ' ' }, 'title'],
  [{ startDate: '2026-02-30' }, 'sourceStart'],
  [{ startDate: '0000-01-01' }, 'sourceStart'],
  [{ startTime: '25:00' }, 'sourceStart'],
  [{ endDate: '2026-11-29' }, 'sourceEnd'],
  [{ endTime: '09:00' }, 'sourceEnd'],
  [{ endTime: '09:00:00' }, 'sourceEnd'],
  [{ endTime: '' }, 'sourceEnd'],
  [{ timeZone: 'Invalid/Zone' }, 'timeZone'],
  [{ timeZone: '' }, 'timeZone'],
  [{ allDay: true }, 'sourceEnd'],
])('rejects invalid event input %s', (change, field) => {
  expect(
    eventRequest({ ...draft, ...change }, 'one').errors[field as string],
  ).toBeTruthy()
})

it('accepts leap dates, events across midnight, and timed events with no end', () => {
  expect(
    eventRequest(
      { ...draft, startDate: '2028-02-29', endDate: '2028-03-01' },
      'one',
    ).errors,
  ).toEqual({})
  expect(
    eventRequest(
      { ...draft, startTime: '23:00', endDate: '2026-12-01', endTime: '01:00' },
      'one',
    ).errors,
  ).toEqual({})
  expect(
    eventRequest({ ...draft, endDate: '', endTime: '' }, 'one').errors,
  ).toEqual({})
})

it.each([
  { repeatInterval: '0' },
  { repeatInterval: '1.5' },
  { repeatCount: '0' },
  { repeatCount: '-1' },
  { repeatCount: '2.5' },
  { repeatCount: '', repeatUntil: '' },
  { repeatUntil: '2026-02-30' },
  { repeatUntil: '2026-11-29' },
  { repeat: 'SELECTED_DAYS' as const, repeatDays: [] },
  { repeat: 'SELECTED_DAYS' as const, repeatDays: ['TUESDAY'] },
])('rejects invalid recurrence %s', (change) => {
  expect(
    eventRequest(
      {
        ...draft,
        repeat: 'WEEKLY',
        repeatInterval: '1',
        repeatCount: '3',
        ...change,
      },
      'one',
    ).errors.recurrence,
  ).toBeTruthy()
})

it('does not carry selected weekdays into other frequencies, or rules into a one-time event', () => {
  expect(
    eventRequest(
      {
        ...draft,
        repeat: 'MONTHLY',
        repeatInterval: '2',
        repeatCount: '3',
        repeatDays: ['MONDAY'],
      },
      'one',
    ).request.recurrence,
  ).toEqual({
    frequency: 'MONTHLY',
    interval: 2,
    occurrenceCount: 3,
    endDate: undefined,
  })
  expect(
    eventRequest({ ...draft, repeat: '', repeatCount: 'bad' }, 'one').request
      .recurrence,
  ).toBeUndefined()
})

it('keeps Hijri source dates that are not Gregorian dates and defers month-length checks to the backend', () => {
  const result = eventRequest(
    {
      ...draft,
      sourceSystem: 'HIJRI',
      startDate: '1445-02-30',
      endDate: '1445-03-01',
      allDay: true,
    },
    'calendar',
  )
  expect(result.errors).toEqual({})
  expect(result.request).toMatchObject({
    sourceSystem: 'HIJRI',
    sourceStart: { year: 1445, month: 2, day: 30 },
  })
})
it('allows Malayalam day 32 and source-calendar recurrence end dates', () => {
  const result = eventRequest(
    {
      ...draft,
      sourceSystem: 'MALAYALAM',
      startDate: '1202-01-32',
      endDate: '',
      allDay: true,
      repeat: 'MONTHLY',
      repeatInterval: '1',
      repeatCount: '3',
      repeatUntil: '1203-01-32',
    },
    'calendar',
  )
  expect(result.errors).toEqual({})
  expect(result.request.recurrence?.endDate).toEqual({
    year: 1203,
    month: 1,
    day: 32,
  })
})
it.each(['HIJRI', 'MALAYALAM'] as const)(
  'does not treat %s source dates as Gregorian weekdays',
  (sourceSystem) => {
    const result = eventRequest(
      {
        ...draft,
        sourceSystem,
        startDate: sourceSystem === 'HIJRI' ? '1445-09-01' : '1202-01-01',
        endDate: '',
        allDay: true,
        repeat: 'SELECTED_DAYS',
        repeatInterval: '1',
        repeatCount: '3',
        repeatDays: ['MONDAY'],
      },
      'calendar',
    )
    expect(result.errors).toEqual({})
    expect(result.request.sourceSystem).toBe(sourceSystem)
  },
)
it.each([
  ['HIJRI', '1445-09-31'],
  ['MALAYALAM', '1202-01-33'],
] as const)(
  'rejects out-of-shape %s source dates',
  (sourceSystem, startDate) => {
    expect(
      eventRequest({ ...draft, sourceSystem, startDate }, 'calendar').errors
        .sourceStart,
    ).toBeTruthy()
  },
)

/** Yearly rules preserve source dates; the backend owns skipping invalid years. */
it.each([
  ['GREGORIAN', '2024-02-29'],
  ['HIJRI', '1445-09-30'],
  ['MALAYALAM', '1201-12-32'],
] as const)(
  'builds a yearly %s rule without projecting source dates',
  (sourceSystem, startDate) => {
    const result = eventRequest(
      {
        ...draft,
        sourceSystem,
        startDate,
        endDate: '',
        endTime: '',
        repeat: 'YEARLY',
        repeatInterval: '2',
        repeatCount: '3',
        repeatUntil: startDate,
        repeatDays: ['MONDAY'],
      },
      'calendar',
    )
    expect(result.errors).toEqual({})
    expect(result.request.recurrence).toEqual({
      frequency: 'YEARLY',
      interval: 2,
      occurrenceCount: 3,
      endDate: {
        year: Number(startDate.slice(0, 4)),
        month: Number(startDate.slice(5, 7)),
        day: Number(startDate.slice(8, 10)),
      },
    })
    expect(result.request.recurrence).not.toHaveProperty('daysOfWeek')
  },
)
