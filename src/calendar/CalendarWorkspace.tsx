import { useEffect, useState } from 'react'
import CalendarExport from '../components/CalendarExport'
import { Calendar, dateFnsLocalizer } from 'react-big-calendar'
import type { View } from 'react-big-calendar'
import {
  format,
  getDay,
  parse,
  startOfWeek,
  subDays,
  isSameDay,
} from 'date-fns'
import { enUS } from 'date-fns/locale/en-US'
import { api, ApiError } from '../lib/api'
import { displayEvent, visibleRange } from './dates'
import type { DisplayEvent, Occurrence } from './dates'
import 'react-big-calendar/lib/css/react-big-calendar.css'

const localizer = dateFnsLocalizer({
  format,
  parse,
  startOfWeek,
  getDay,
  locales: { 'en-US': enUS },
})

function errorMessage(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 401)
      return 'Your session has expired. Sign in again to continue.'
    if (error.status === 403)
      return 'You no longer have access to this calendar.'
    if (error.status === 404) return 'This calendar is no longer available.'
    if (error.status === 422)
      return 'An event uses unsupported or invalid calendar dates. Please contact the calendar owner.'
    if (error.status === 503)
      return 'Event storage is not connected yet. Please try again later.'
  }
  return 'Could not load the calendar. Please try again.'
}

export default function CalendarDisplay({
  accessToken,
  calendarId,
  color,
  refreshKey = 0,
  onLogin,
  onEdit,
  onDelete,
}: {
  accessToken: string
  calendarId: string
  color: string
  refreshKey?: number
  onLogin: () => void
  onEdit?: (eventId: string) => void
  onDelete?: (eventId: string, title: string) => void
}) {
  const [date, setDate] = useState(new Date())
  const [view, setView] = useState<View>('month')
  const [events, setEvents] = useState<DisplayEvent[]>([])
  const [selected, setSelected] = useState<DisplayEvent | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [retry, setRetry] = useState(0)
  const range = visibleRange(date, view)

  useEffect(() => {
    if (!calendarId) return
    const controller = new AbortController()
    const query = new URLSearchParams({ start: range.start, end: range.end })
    api
      .request<Occurrence[]>(
        `calendars/${encodeURIComponent(calendarId)}/occurrences?${query}`,
        {
          accessToken,
          signal: controller.signal,
        },
      )
      .then((result) => {
        if (controller.signal.aborted) return
        setEvents((result ?? []).map(displayEvent))
        setSelected(null)
        setError('')
        setExpired(false)
        setLoading(false)
      })
      .catch((reason) => {
        if (controller.signal.aborted) return
        setEvents([])
        setError(errorMessage(reason))
        setExpired(reason instanceof ApiError && reason.status === 401)
        setLoading(false)
      })
    return () => controller.abort()
  }, [accessToken, calendarId, range.start, range.end, retry, refreshKey])

  function beginLoad() {
    setEvents([])
    setSelected(null)
    setError('')
    setLoading(Boolean(calendarId))
  }

  return (
    <div className="calendar-display">
      <div className="calendar-status" aria-live="polite">
        {loading && <span>Loading calendar…</span>}
        {error && (
          <span role="alert">
            {error}{' '}
            <button
              onClick={() => {
                if (expired) {
                  onLogin()
                  return
                }
                beginLoad()
                setRetry(retry + 1)
              }}
            >
              {expired ? 'Sign in again' : 'Retry'}
            </button>
          </span>
        )}

        {!loading && !error && calendarId && !events.length && (
          <span>No events in this range.</span>
        )}
      </div>
      <section
        aria-label="Calendar view"
        aria-busy={loading}
        className="calendar-container"
      >
        <Calendar<DisplayEvent>
          localizer={localizer}
          culture="en-US"
          events={events}
          date={date}
          view={view}
          views={['month', 'week', 'day', 'agenda']}
          length={30}
          onNavigate={(next) => {
            const nextRange = visibleRange(next, view)
            if (nextRange.start !== range.start || nextRange.end !== range.end)
              beginLoad()
            setDate(next)
          }}
          onView={(next) => {
            if (next !== view) beginLoad()
            setView(next)
          }}
          onSelectEvent={setSelected}
          startAccessor="start"
          endAccessor="end"
          eventPropGetter={() => ({
            style: {
              backgroundColor: color,
            },
          })}
        />
      </section>
      <CalendarExport
        key={`${calendarId}:${range.start}:${range.end}:${refreshKey}`}
        accessToken={accessToken}
        calendarId={calendarId}
        range={range}
        disabled={loading || !!error || !calendarId || expired}
        onLogin={onLogin}
      />
      {selected && (
        <aside className="event-details" aria-label="Event details">
          <button className="close-details" onClick={() => setSelected(null)}>
            Close
          </button>
          <h2>{selected.title}</h2>
          <p>
            {selected.allDay
              ? `${format(selected.start, 'PP')}${isSameDay(selected.start, subDays(selected.end, 1)) ? '' : ` – ${format(subDays(selected.end, 1), 'PP')}`} · All day`
              : `${format(selected.start, 'PPp')} – ${format(selected.end, 'PPp')}`}
          </p>
          {selected.location && <p>{selected.location}</p>}
          {selected.description && <p>{selected.description}</p>}
          {onEdit && (
            <button onClick={() => onEdit(selected.eventId)}>Edit event</button>
          )}
          {onDelete && (
            <button
              className="danger"
              onClick={() => onDelete(selected.eventId, selected.title)}
            >
              Delete event
            </button>
          )}
        </aside>
      )}
    </div>
  )
}
