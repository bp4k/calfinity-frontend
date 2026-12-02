import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, SyntheticEvent } from 'react'
import CalendarExport from '../components/CalendarExport'
import Icon from '../components/Icons'
import { Calendar, dateFnsLocalizer } from 'react-big-calendar'
import type {
  Components,
  EventProps,
  Formats,
  HeaderProps,
  SlotInfo,
  ToolbarProps,
  View,
} from 'react-big-calendar'
import {
  addDays,
  addMinutes,
  addMonths,
  format,
  getDay,
  isSameDay,
  isSameMonth,
  isSameYear,
  isToday,
  parse,
  startOfDay,
  startOfWeek,
  subDays,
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

/** A time range picked on the grid (by dragging or clicking) for a new event. */
export interface SlotSelection {
  start: Date
  end: Date
  allDay: boolean
}

const PLACEHOLDER_ID = '__new-event-placeholder__'
const VIEW_OPTIONS: [View, string, string][] = [
  ['day', 'Day', 'D'],
  ['week', 'Week', 'W'],
  ['month', 'Month', 'M'],
  ['agenda', 'Schedule', 'A'],
]
const AGENDA_LENGTH = 30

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

/** Picks black or white text for legible labels on a calendar-colored chip. */
function readableTextColor(color: string) {
  const match = /^#([0-9a-f]{6})$/i.exec(color)
  if (!match) return '#fff'
  const value = parseInt(match[1], 16)
  const channel = (shift: number) => {
    const c = ((value >> shift) & 255) / 255
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
  }
  const luminance =
    0.2126 * channel(16) + 0.7152 * channel(8) + 0.0722 * channel(0)
  return luminance > 0.45 ? '#202124' : '#fff'
}

function shortTime(date: Date) {
  return format(date, date.getMinutes() ? 'h:mmaaa' : 'haaa')
}

const formats: Formats = {
  timeGutterFormat: (date: Date) => format(date, 'h a'),
  weekdayFormat: (date: Date) => format(date, 'EEE'),
  dayHeaderFormat: (date: Date) => format(date, 'EEEE, MMMM d, yyyy'),
  monthHeaderFormat: (date: Date) => format(date, 'MMMM yyyy'),
  dayRangeHeaderFormat: ({ start, end }: { start: Date; end: Date }) =>
    isSameMonth(start, end)
      ? format(start, 'MMMM yyyy')
      : isSameYear(start, end)
        ? `${format(start, 'MMM')} – ${format(end, 'MMM yyyy')}`
        : `${format(start, 'MMM yyyy')} – ${format(end, 'MMM yyyy')}`,
  eventTimeRangeFormat: ({ start, end }: { start: Date; end: Date }) =>
    `${shortTime(start)} – ${shortTime(end)}`,
}

function Toolbar({
  label,
  onNavigate,
  onView,
  view,
}: ToolbarProps<DisplayEvent, object>) {
  return (
    <div className="calendar-toolbar">
      <button
        type="button"
        className="pill-button"
        title={format(new Date(), 'EEEE, MMMM d')}
        onClick={() => onNavigate('TODAY')}
      >
        Today
      </button>
      <div className="toolbar-nav">
        <button
          type="button"
          className="icon-button"
          aria-label="Previous"
          title="Previous period (K)"
          onClick={() => onNavigate('PREV')}
        >
          <Icon name="chevronLeft" />
        </button>
        <button
          type="button"
          className="icon-button"
          aria-label="Next"
          title="Next period (J)"
          onClick={() => onNavigate('NEXT')}
        >
          <Icon name="chevronRight" />
        </button>
      </div>
      <h2 className="toolbar-label">{label}</h2>
      <div className="view-switcher" role="group" aria-label="Choose view">
        {VIEW_OPTIONS.map(([value, text, key]) => (
          <button
            type="button"
            key={value}
            aria-pressed={view === value}
            title={`${text} (${key})`}
            onClick={() => onView(value)}
          >
            {text}
          </button>
        ))}
      </div>
    </div>
  )
}

function DayColumnHeader({ date }: HeaderProps) {
  return (
    <span className={`day-header${isToday(date) ? ' is-today' : ''}`}>
      <span className="day-header-weekday">{format(date, 'EEE')}</span>
      <span className="day-header-number">{format(date, 'd')}</span>
    </span>
  )
}

function spansDays(event: DisplayEvent) {
  return (
    event.allDay || !isSameDay(event.start, new Date(event.end.getTime() - 1))
  )
}

function MonthEvent({ event, title }: EventProps<DisplayEvent>) {
  if (spansDays(event)) return <span>{title}</span>
  return (
    <span className="month-timed-event">
      <span className="month-event-dot" aria-hidden="true" />
      <span className="month-event-time">{shortTime(event.start)}</span>{' '}
      <span>{title}</span>
    </span>
  )
}

const components: Components<DisplayEvent, object> = {
  toolbar: Toolbar,
  week: { header: DayColumnHeader },
  day: { header: DayColumnHeader },
  month: { event: MonthEvent },
}

function navigateDate(date: Date, view: View, step: 1 | -1) {
  if (view === 'month') return addMonths(date, step)
  if (view === 'week') return addDays(date, 7 * step)
  if (view === 'agenda') return addDays(date, AGENDA_LENGTH * step)
  return addDays(date, step)
}

function popoverPosition(anchor: DOMRect | null): CSSProperties | undefined {
  if (!anchor || typeof window === 'undefined' || window.innerWidth < 640)
    return undefined
  const width = 380
  const gap = 10
  const fitsRight = anchor.right + gap + width < window.innerWidth - 8
  const left = fitsRight
    ? anchor.right + gap
    : Math.max(8, anchor.left - gap - width)
  const top = Math.min(Math.max(8, anchor.top), window.innerHeight - 320)
  return { position: 'fixed', top, left, width }
}

export default function CalendarDisplay({
  accessToken,
  calendarId,
  color,
  refreshKey = 0,
  onLogin,
  onEdit,
  onDelete,
  date: controlledDate,
  onDateChange,
  view: controlledView,
  onViewChange,
  onSelectSlot,
  placeholder,
}: {
  accessToken: string
  calendarId: string
  color: string
  refreshKey?: number
  onLogin: () => void
  onEdit?: (eventId: string) => void
  onDelete?: (eventId: string, title: string) => void
  /** Optional controlled date; the view manages its own date when omitted. */
  date?: Date
  onDateChange?: (date: Date) => void
  /** Optional controlled view; defaults to month when omitted. */
  view?: View
  onViewChange?: (view: View) => void
  /** Enables click/drag selection of empty time to start a new event. */
  onSelectSlot?: (slot: SlotSelection) => void
  /** Temporary block shown while a new event is being drafted. */
  placeholder?: SlotSelection | null
}) {
  const [internalDate, setInternalDate] = useState(() => new Date())
  const [internalView, setInternalView] = useState<View>('month')
  const date = controlledDate ?? internalDate
  const view = controlledView ?? internalView
  const [events, setEvents] = useState<DisplayEvent[]>([])
  const [selected, setSelected] = useState<DisplayEvent | null>(null)
  const [anchor, setAnchor] = useState<DOMRect | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [expired, setExpired] = useState(false)
  const [retry, setRetry] = useState(0)
  const range = visibleRange(date, view)
  const rangeKey = `${calendarId}|${range.start}|${range.end}`
  const [loadedKey, setLoadedKey] = useState(rangeKey)
  const details = useRef<HTMLElement>(null)

  function beginLoad() {
    setEvents([])
    setSelected(null)
    setError('')
    setLoading(Boolean(calendarId))
  }
  // A new visible range (from the toolbar, the sidebar, or shortcuts) starts a fresh load.
  if (loadedKey !== rangeKey) {
    setLoadedKey(rangeKey)
    beginLoad()
  }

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

  function changeDate(next: Date) {
    setInternalDate(next)
    onDateChange?.(next)
  }
  function changeView(next: View) {
    setInternalView(next)
    onViewChange?.(next)
  }

  // Keyboard shortcuts in the spirit of desktop calendar apps.
  const latest = useRef({ date, view, changeDate, changeView })
  useEffect(() => {
    latest.current = { date, view, changeDate, changeView }
  })
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.defaultPrevented) return
      if (event.key === 'Escape') {
        setSelected(null)
        return
      }
      const target = event.target as HTMLElement | null
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        target?.closest('input, textarea, select, [contenteditable="true"]') ||
        document.querySelector('[aria-modal="true"]')
      )
        return
      const { date, view, changeDate, changeView } = latest.current
      const key = event.key.toLowerCase()
      const nextView = VIEW_OPTIONS.find(
        ([, , shortcut]) => shortcut.toLowerCase() === key,
      )?.[0]
      if (key === 't') changeDate(new Date())
      else if (key === 'j' || key === 'n')
        changeDate(navigateDate(date, view, 1))
      else if (key === 'k' || key === 'p')
        changeDate(navigateDate(date, view, -1))
      else if (nextView) changeView(nextView)
      else return
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  useEffect(() => {
    if (selected) details.current?.focus()
  }, [selected])

  const shownEvents = useMemo(
    () =>
      placeholder
        ? [
            ...events,
            {
              id: PLACEHOLDER_ID,
              eventId: PLACEHOLDER_ID,
              calendarId,
              title: '(No title)',
              allDay: placeholder.allDay,
              start: placeholder.start,
              end: placeholder.end,
              gregorianStart: placeholder.start.toISOString(),
              gregorianEnd: placeholder.end.toISOString(),
            },
          ]
        : events,
    [events, placeholder, calendarId],
  )
  const scrollToTime = useMemo(() => {
    const now = new Date()
    return new Date(1970, 0, 1, Math.max(0, now.getHours() - 1))
  }, [])

  function handleSelectSlot(slot: SlotInfo) {
    if (!onSelectSlot) return
    const start = new Date(slot.start)
    let end = new Date(slot.end)
    const midnight = (value: Date) =>
      startOfDay(value).getTime() === value.getTime()
    const allDay =
      view === 'month' || (midnight(start) && midnight(end) && end > start)
    // A single click on the time grid creates a one-hour event, as in most calendars.
    if (!allDay && slot.action === 'click') end = addMinutes(start, 60)
    if (allDay && end <= start) end = addDays(startOfDay(start), 1)
    onSelectSlot({ start, end, allDay })
  }

  // Drag selection hit-tests with elementFromPoint; skip it where that API is missing (e.g. jsdom).
  const selectable =
    !!onSelectSlot &&
    typeof document !== 'undefined' &&
    typeof document.elementFromPoint === 'function'
  const textColor = readableTextColor(color)
  return (
    <div
      className="calendar-display"
      style={
        {
          '--calendar-color': color,
          '--calendar-text': textColor,
        } as CSSProperties
      }
    >
      <div className="calendar-status" aria-live="polite">
        {loading && <span className="status-chip">Loading calendar…</span>}
        {error && (
          <span role="alert" className="status-chip is-error">
            {error}{' '}
            <button
              className="text-button"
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
          <span className="status-chip is-quiet">No events in this range.</span>
        )}
      </div>
      <section
        aria-label="Calendar view"
        aria-busy={loading}
        className={`calendar-container view-${view}${selectable ? ' is-selectable' : ''}`}
      >
        <Calendar<DisplayEvent>
          localizer={localizer}
          culture="en-US"
          events={shownEvents}
          date={date}
          view={view}
          views={['month', 'week', 'day', 'agenda']}
          length={AGENDA_LENGTH}
          formats={formats}
          components={components}
          popup
          scrollToTime={scrollToTime}
          selectable={selectable}
          longPressThreshold={250}
          onSelectSlot={handleSelectSlot}
          onNavigate={changeDate}
          onView={changeView}
          onSelectEvent={(event, domEvent: SyntheticEvent) => {
            if (event.id === PLACEHOLDER_ID) return
            const target = domEvent?.currentTarget as HTMLElement | undefined
            setAnchor(target?.getBoundingClientRect?.() ?? null)
            setSelected(event)
          }}
          startAccessor="start"
          endAccessor="end"
          eventPropGetter={(event) => ({
            className: [
              event.id === PLACEHOLDER_ID ? 'is-placeholder' : '',
              spansDays(event) ? 'is-spanning' : 'is-timed',
            ]
              .filter(Boolean)
              .join(' '),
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
        <aside
          ref={details}
          tabIndex={-1}
          className="event-details"
          aria-label="Event details"
          style={popoverPosition(anchor)}
        >
          <div className="event-details-actions">
            {onEdit && (
              <button
                className="icon-button"
                aria-label="Edit event"
                title="Edit event"
                onClick={() => {
                  setSelected(null)
                  onEdit(selected.eventId)
                }}
              >
                <Icon name="edit" />
              </button>
            )}
            {onDelete && (
              <button
                className="icon-button"
                aria-label="Delete event"
                title="Delete event"
                onClick={() => onDelete(selected.eventId, selected.title)}
              >
                <Icon name="trash" />
              </button>
            )}
            <button
              className="icon-button close-details"
              aria-label="Close"
              title="Close"
              onClick={() => setSelected(null)}
            >
              <Icon name="close" />
            </button>
          </div>
          <div className="event-details-row">
            <span className="event-details-swatch" aria-hidden="true" />
            <div>
              <h2>{selected.title}</h2>
              <p>
                {selected.allDay
                  ? `${format(selected.start, 'PP')}${isSameDay(selected.start, subDays(selected.end, 1)) ? '' : ` – ${format(subDays(selected.end, 1), 'PP')}`} · All day`
                  : `${format(selected.start, 'PPp')} – ${format(selected.end, 'PPp')}`}
              </p>
            </div>
          </div>
          {selected.location && (
            <div className="event-details-row">
              <Icon name="location" className="event-details-icon" />
              <p>{selected.location}</p>
            </div>
          )}
          {selected.description && (
            <div className="event-details-row">
              <Icon name="notes" className="event-details-icon" />
              <p className="event-details-description">
                {selected.description}
              </p>
            </div>
          )}
        </aside>
      )}
    </div>
  )
}
