import {
  addDays,
  endOfMonth,
  endOfWeek,
  startOfDay,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import type { View } from 'react-big-calendar'

export interface Occurrence {
  eventId: string
  calendarId: string
  title: string
  description?: string
  location?: string
  gregorianStart: string
  gregorianEnd: string
  allDay: boolean
}
export interface DisplayEvent extends Occurrence {
  id: string
  start: Date
  end: Date
}

export function visibleRange(date: Date, view: View) {
  let start = startOfDay(date)
  let end = addDays(start, 1)
  if (view === 'month') {
    start = startOfWeek(startOfMonth(date))
    end = addDays(startOfDay(endOfWeek(endOfMonth(date))), 1)
  } else if (view === 'week') {
    start = startOfWeek(date)
    end = addDays(start, 7)
  } else if (view === 'agenda') {
    end = addDays(start, 30)
  }
  // Include floating all-day dates as well as local-time timed events.
  const utcStart = Date.UTC(
    start.getFullYear(),
    start.getMonth(),
    start.getDate(),
  )
  const utcEnd = Date.UTC(end.getFullYear(), end.getMonth(), end.getDate())
  return {
    start: new Date(Math.min(start.getTime(), utcStart)).toISOString(),
    end: new Date(Math.max(end.getTime(), utcEnd)).toISOString(),
  }
}

export function displayEvent(occurrence: Occurrence): DisplayEvent {
  function displayDate(value: string) {
    if (!occurrence.allDay) return new Date(value)
    const [year, month, day] = value.slice(0, 10).split('-').map(Number)
    return new Date(year, month - 1, day)
  }
  const start = displayDate(occurrence.gregorianStart)
  const end = displayDate(occurrence.gregorianEnd)
  if (
    !Number.isFinite(start.getTime()) ||
    !Number.isFinite(end.getTime()) ||
    end < start ||
    (occurrence.allDay && end.getTime() === start.getTime())
  ) {
    throw new Error('The calendar returned an invalid occurrence date.')
  }
  return {
    ...occurrence,
    id: `${occurrence.eventId}:${occurrence.gregorianStart}`,
    start,
    end,
  }
}
