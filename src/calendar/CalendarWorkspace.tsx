import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, SyntheticEvent } from 'react'
import {
  Badge,
  Body1,
  Button,
  Card,
  Spinner,
  Title3,
  ToggleButton,
  Toolbar,
  ToolbarButton,
} from '@fluentui/react-components'
import Icon from '../components/Icons'
import { ErrorBar } from '../components/ui'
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

function CalendarToolbar({
  label,
  onNavigate,
  onView,
  view,
}: ToolbarProps<DisplayEvent, object>) {
  return (
    <Toolbar className="calendar-toolbar" aria-label="Calendar controls">
      <ToolbarButton
        appearance="subtle"
        className="today-button"
        title={format(new Date(), 'EEEE, MMMM d')}
        onClick={() => onNavigate('TODAY')}
      >
        Today
      </ToolbarButton>
      <div className="toolbar-nav">
        <ToolbarButton
          appearance="subtle"
          icon={<Icon name="chevronLeft" size={16} />}
          aria-label="Previous"
          title="Previous period (K)"
          onClick={() => onNavigate('PREV')}
        />
        <ToolbarButton
          appearance="subtle"
          icon={<Icon name="chevronRight" size={16} />}
          aria-label="Next"
          title="Next period (J)"
          onClick={() => onNavigate('NEXT')}
        />
      </div>
      <Title3 as="h2" className="toolbar-label">
        {label}
      </Title3>
      <div className="view-switcher" role="group" aria-label="Choose view">
        {VIEW_OPTIONS.map(([value, text, key]) => (
          <ToggleButton
            key={value}
            appearance={view === value ? 'primary' : 'subtle'}
            checked={view === value}
            title={`${text} (${key})`}
            onClick={() => onView(value)}
          >
            {text}
          </ToggleButton>
        ))}
      </div>
    </Toolbar>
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
  toolbar: CalendarToolbar,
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

/** A calendar whose events are shown together with the others on the grid. */
export interface DisplayCalendar {
  id: string
  name: string
  color: string
  /** Whether the person may edit or delete this calendar's events. */
  editable: boolean
}

function calendarStyle(color: string) {
  return {
    '--calendar-color': color,
    '--calendar-text': readableTextColor(color),
  } as CSSProperties
}

export default function CalendarDisplay({
  accessToken,
  calendars,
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
  placeholderColor,
}: {
  accessToken: string
  /** Calendars to overlay; events are colored by their calendar. */
  calendars: DisplayCalendar[]
  refreshKey?: number
  onLogin: () => void
  onEdit?: (eventId: string, calendarId: string) => void
  onDelete?: (eventId: string, title: string, calendarId: string) => void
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
  /** Color of the calendar a new event will be saved to. */
  placeholderColor?: string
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
  const calendarIds = calendars.map((calendar) => calendar.id).join(',')
  const rangeKey = `${calendarIds}|${range.start}|${range.end}`
  const [loadedKey, setLoadedKey] = useState(rangeKey)
  const details = useRef<HTMLDivElement>(null)
  const byId = useMemo(
    () => new Map(calendars.map((calendar) => [calendar.id, calendar])),
    [calendars],
  )

  function beginLoad() {
    setEvents([])
    setSelected(null)
    setError('')
    setLoading(Boolean(calendarIds))
  }
  // A new visible range (from the toolbar, the sidebar, or shortcuts) starts a fresh load.
  if (loadedKey !== rangeKey) {
    setLoadedKey(rangeKey)
    beginLoad()
  }

  useEffect(() => {
    if (!calendarIds) return
    const controller = new AbortController()
    const query = new URLSearchParams({ start: range.start, end: range.end })
    // Load each calendar independently so one failure still shows the others.
    Promise.allSettled(
      calendarIds
        .split(',')
        .map((id) =>
          api
            .request<Occurrence[]>(
              `calendars/${encodeURIComponent(id)}/occurrences?${query}`,
              { accessToken, signal: controller.signal },
            )
            .then((result) => (result ?? []).map(displayEvent)),
        ),
    ).then((results) => {
      if (controller.signal.aborted) return
      const loaded: DisplayEvent[] = []
      let failure: unknown = null
      for (const result of results) {
        if (result.status === 'fulfilled') loaded.push(...result.value)
        else failure ??= result.reason
      }
      setEvents(loaded)
      setSelected(null)
      setError(failure ? errorMessage(failure) : '')
      setExpired(failure instanceof ApiError && failure.status === 401)
      setLoading(false)
    })
    return () => controller.abort()
  }, [accessToken, calendarIds, range.start, range.end, retry, refreshKey])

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
              calendarId: '',
              title: '(No title)',
              allDay: placeholder.allDay,
              start: placeholder.start,
              end: placeholder.end,
              gregorianStart: placeholder.start.toISOString(),
              gregorianEnd: placeholder.end.toISOString(),
            },
          ]
        : events,
    [events, placeholder],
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
  const selectionColor =
    placeholderColor ?? calendars[0]?.color ?? 'var(--primary)'
  const selectedCalendar = selected ? byId.get(selected.calendarId) : undefined
  return (
    <div className="calendar-display" style={calendarStyle(selectionColor)}>
      <div className="calendar-status" aria-live="polite">
        {loading && (
          <Badge
            appearance="filled"
            color="informative"
            size="large"
            className="status-chip"
            icon={<Spinner size="extra-tiny" />}
          >
            Loading calendar…
          </Badge>
        )}
        {error && (
          <ErrorBar
            className="status-chip"
            layout="singleline"
            actions={
              <Button
                size="small"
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
              </Button>
            }
          >
            {error}
          </ErrorBar>
        )}

        {!loading && !error && calendarIds && !events.length && (
          <Badge appearance="tint" color="subtle" size="large">
            No events in this range.
          </Badge>
        )}
        {!calendarIds && (
          <Badge appearance="tint" color="subtle" size="large">
            No calendars selected. Turn one on in the sidebar.
          </Badge>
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
            style:
              event.id === PLACEHOLDER_ID
                ? calendarStyle(selectionColor)
                : calendarStyle(
                    byId.get(event.calendarId)?.color ?? selectionColor,
                  ),
          })}
        />
      </section>
      {selected && (
        <Card
          ref={details}
          role="complementary"
          tabIndex={-1}
          focusMode="off"
          className="event-details"
          aria-label="Event details"
          style={{
            ...popoverPosition(anchor),
            ...calendarStyle(selectedCalendar?.color ?? selectionColor),
          }}
        >
          <div className="event-details-actions">
            {onEdit && selectedCalendar?.editable && (
              <Button
                appearance="subtle"
                icon={<Icon name="edit" size={18} />}
                aria-label="Edit event"
                title="Edit event"
                onClick={() => {
                  setSelected(null)
                  onEdit(selected.eventId, selected.calendarId)
                }}
              />
            )}
            {onDelete && selectedCalendar?.editable && (
              <Button
                appearance="subtle"
                icon={<Icon name="trash" size={18} />}
                aria-label="Delete event"
                title="Delete event"
                onClick={() =>
                  onDelete(
                    selected.eventId,
                    selected.title,
                    selected.calendarId,
                  )
                }
              />
            )}
            <Button
              appearance="subtle"
              icon={<Icon name="close" size={18} />}
              aria-label="Close"
              title="Close"
              onClick={() => setSelected(null)}
            />
          </div>
          <div className="event-details-row">
            <span className="event-details-swatch" aria-hidden="true" />
            <div>
              <Title3 as="h2">{selected.title}</Title3>
              <Body1 as="p">
                {selected.allDay
                  ? `${format(selected.start, 'PP')}${isSameDay(selected.start, subDays(selected.end, 1)) ? '' : ` – ${format(subDays(selected.end, 1), 'PP')}`} · All day`
                  : `${format(selected.start, 'PPp')} – ${format(selected.end, 'PPp')}`}
              </Body1>
            </div>
          </div>
          {selectedCalendar && (
            <div className="event-details-row">
              <Icon name="event" className="event-details-icon" />
              <Body1 as="p">{selectedCalendar.name}</Body1>
            </div>
          )}
          {selected.location && (
            <div className="event-details-row">
              <Icon name="location" className="event-details-icon" />
              <Body1 as="p">{selected.location}</Body1>
            </div>
          )}
          {selected.description && (
            <div className="event-details-row">
              <Icon name="notes" className="event-details-icon" />
              <Body1 as="p" className="event-details-description">
                {selected.description}
              </Body1>
            </div>
          )}
        </Card>
      )}
    </div>
  )
}
