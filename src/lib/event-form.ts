import type { CreateEventRequestDto, SourceDateDto } from './api/events'

export interface EventDraft {
  title: string
  description: string
  location: string
  allDay: boolean
  startDate: string
  startTime: string
  endDate: string
  endTime: string
  timeZone: string
}

export type EventFieldErrors = Record<string, string>

function dateParts(value: string): SourceDateDto | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null
  const [year, month, day] = value.split('-').map(Number)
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
  const title = draft.title.trim()
  if (!title || title.length > 255)
    errors.title = 'Enter a title of 1–255 characters.'
  if (draft.location.trim().length > 255)
    errors.location = 'Location must be at most 255 characters.'
  const start = dateParts(draft.startDate)
  const end = dateParts(draft.endDate)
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
  return {
    errors,
    request: {
      calendarId,
      title,
      description: draft.description.trim() || undefined,
      location: draft.location.trim() || undefined,
      allDay: draft.allDay,
      timeZone: draft.allDay ? undefined : draft.timeZone.trim(),
      sourceSystem: 'GREGORIAN',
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
