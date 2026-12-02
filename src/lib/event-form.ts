import type {
  CalendarSystem,
  CreateEventRequestDto,
  RecurrenceFrequency,
  RecurrenceRuleDto,
  SourceDateDto,
} from './api/events'

export interface EventDraft {
  sourceSystem?: CalendarSystem
  title: string
  description: string
  location: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  timeZone: string
  repeat?: RecurrenceFrequency | ''
  repeatInterval?: string
  repeatDays?: string[]
  repeatCount?: string
  repeatUntil?: string
}

export const weekdays = [
  'MONDAY',
  'TUESDAY',
  'WEDNESDAY',
  'THURSDAY',
  'FRIDAY',
  'SATURDAY',
  'SUNDAY',
]

export type EventFieldErrors = Record<string, string>

function dateParts(
  value: string,
  system: CalendarSystem,
): SourceDateDto | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
  if (system !== 'GREGORIAN') {
    return year >= 1 &&
      year <= 9999 &&
      month >= 1 &&
      month <= 12 &&
      day >= 1 &&
      day <= (system === 'HIJRI' ? 30 : 32)
      ? { year, month, day }
      : null
  }
  const date = new Date(0)
  date.setUTCFullYear(year, month - 1, day)
  if (
    year < 1 ||
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  )
    return null
  return { year, month, day }
}

function validTime(value: string) {
  return /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d(\.\d{1,6})?)?$/.test(value)
}

export function eventRequest(
  draft: EventDraft,
  calendarId: string,
): {
  request: CreateEventRequestDto
  errors: EventFieldErrors
} {
  const errors: EventFieldErrors = {}
  const system = draft.sourceSystem ?? 'GREGORIAN'
  const title = draft.title.trim()
  if (!title || title.length > 255)
    errors.title = 'Enter a title of 1–255 characters.'
  if (draft.location.trim().length > 255)
    errors.location = 'Location must be at most 255 characters.'
  const start = dateParts(draft.startDate, system)
  const end = dateParts(draft.endDate, system)
  if (!start || (!draft.allDay && !validTime(draft.startTime)))
    errors.sourceStart = draft.allDay
      ? 'Enter a valid start date.'
      : 'Enter a valid start date and time.'
  const hasEnd = draft.allDay
    ? !!draft.endDate
    : !!(draft.endDate || draft.endTime)
  if (hasEnd && (!end || (!draft.allDay && !validTime(draft.endTime))))
    errors.sourceEnd = draft.allDay
      ? 'Enter a valid exclusive end date, or leave it blank.'
      : 'Enter a valid end date and time, or leave both end fields blank.'
  if (start && end && hasEnd) {
    const seconds = (value: string) => {
      const [hours, minutes, seconds = 0] = value.split(':').map(Number)
      return hours * 3600 + minutes * 60 + seconds
    }
    if (
      draft.endDate < draft.startDate ||
      (draft.endDate === draft.startDate &&
        (draft.allDay || seconds(draft.endTime) <= seconds(draft.startTime)))
    )
      errors.sourceEnd = draft.allDay
        ? 'The exclusive end date must be after the start date.'
        : 'End must be after start.'
  }
  if (!draft.allDay) {
    try {
      if (!draft.timeZone.trim()) throw new Error('Missing time zone')
      new Intl.DateTimeFormat('en', { timeZone: draft.timeZone.trim() })
    } catch {
      errors.timeZone = 'Enter a valid time zone, such as America/New_York.'
    }
  }
  let recurrence: RecurrenceRuleDto | undefined
  if (draft.repeat) {
    const interval = Number(draft.repeatInterval)
    const count = draft.repeatCount ? Number(draft.repeatCount) : undefined
    const until = draft.repeatUntil
      ? dateParts(draft.repeatUntil, system)
      : undefined
    if (!Number.isSafeInteger(interval) || interval < 1)
      errors.recurrence = 'Repeat interval must be a positive whole number.'
    else if (count !== undefined && (!Number.isSafeInteger(count) || count < 1))
      errors.recurrence = 'Occurrence count must be a positive whole number.'
    else if (
      draft.repeatUntil &&
      (!until || draft.repeatUntil < draft.startDate)
    )
      errors.recurrence =
        'Repeat until must be a valid date on or after the start date.'
    else if (count === undefined && !until)
      errors.recurrence = 'Enter an occurrence count or a repeat-until date.'
    else if (
      draft.repeat === 'SELECTED_DAYS' &&
      start &&
      system === 'GREGORIAN'
    ) {
      const day = new Date(`${draft.startDate}T12:00:00Z`).getUTCDay()
      if (!draft.repeatDays?.includes(weekdays[(day + 6) % 7]))
        errors.recurrence =
          'Selected weekdays must include the start date’s weekday.'
    }
    recurrence = {
      frequency: draft.repeat,
      interval,
      ...(draft.repeat === 'SELECTED_DAYS' && {
        daysOfWeek: draft.repeatDays ?? [],
      }),
      occurrenceCount: count,
      endDate: until || undefined,
    }
  }
  return {
    errors,
    request: {
      calendarId,
      title,
      description: draft.description.trim() || undefined,
      location: draft.location.trim() || undefined,
      allDay: draft.allDay,
      timeZone: draft.allDay ? undefined : draft.timeZone.trim(),
      sourceSystem: system,
      ...(recurrence && { recurrence }),
      sourceStart: {
        ...(start ?? { year: 0, month: 0, day: 0 }),
        ...(!draft.allDay && {
          time:
            draft.startTime.length === 5
              ? `${draft.startTime}:00`
              : draft.startTime,
        }),
      },
      sourceEnd:
        hasEnd && end
          ? {
              ...end,
              ...(!draft.allDay && {
                time:
                  draft.endTime.length === 5
                    ? `${draft.endTime}:00`
                    : draft.endTime,
              }),
            }
          : undefined,
    },
  }
}
