import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError, createEventApi } from '../lib/api'
import type { EventModel, SourceDateDto } from '../lib/api'
import type { Calendar } from '../lib/api/calendars'
import { eventRequest } from '../lib/event-form'
import type { EventDraft, EventFieldErrors } from '../lib/event-form'

function localDate(date: Date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}
function localTime(date: Date) {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** A start/end chosen on the calendar grid before the editor opened. */
export interface EventSlot {
  start: Date
  end: Date
  allDay: boolean
}

function initialDraft(slot?: EventSlot): EventDraft {
  const today = localDate(new Date())
  const draft: EventDraft = {
    title: '',
    description: '',
    location: '',
    allDay: false,
    startDate: today,
    startTime: '09:00',
    endDate: today,
    endTime: '10:00',
    timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
  }
  if (!slot) return draft
  draft.allDay = slot.allDay
  draft.startDate = localDate(slot.start)
  draft.endDate = localDate(slot.end)
  if (!slot.allDay) {
    draft.startTime = localTime(slot.start)
    draft.endTime = localTime(slot.end)
  }
  return draft
}

function dateInput(date?: SourceDateDto | null) {
  return date
    ? `${String(date.year).padStart(4, '0')}-${String(date.month).padStart(2, '0')}-${String(date.day).padStart(2, '0')}`
    : ''
}

export default function EventEditor({
  calendar,
  accessToken,
  eventId,
  initialSlot,
  onCreated,
  onCancel,
  onSessionExpired,
  onRefreshCalendars,
}: {
  calendar: Calendar
  accessToken: string
  eventId?: string
  /** Prefills the dates of a new event (ignored when editing). */
  initialSlot?: EventSlot
  onCreated: (event: EventModel) => void
  onCancel: () => void
  onSessionExpired: () => void
  onRefreshCalendars: () => void
}) {
  const events = useMemo(
    () => createEventApi(api, async () => accessToken),
    [accessToken],
  )
  const [draft, setDraft] = useState(() =>
    initialDraft(eventId ? undefined : initialSlot),
  )
  const [original, setOriginal] = useState<EventModel | null>(null)
  const [loading, setLoading] = useState(!!eventId)
  const [loadFailed, setLoadFailed] = useState(false)
  const [retry, setRetry] = useState(0)
  const [errors, setErrors] = useState<EventFieldErrors>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [blocked, setBlocked] = useState(false)
  const [needsRefresh, setNeedsRefresh] = useState(false)
  const [dirty, setDirty] = useState(false)
  const [confirmDiscard, setConfirmDiscard] = useState(false)
  const mutation = useRef<AbortController | null>(null)
  const title = useRef<HTMLInputElement>(null)
  const id = useId()

  useEffect(() => {
    if (!eventId || calendar.currentUserRole === 'VIEWER') return
    const controller = new AbortController()
    events
      .getEvent(eventId, { signal: controller.signal })
      .then((event) => {
        if (controller.signal.aborted) return
        if (
          event.calendarId !== calendar.id ||
          event.sourceSystem !== 'GREGORIAN' ||
          event.recurrence
        ) {
          setBlocked(true)
          setMessage(
            'Only one-time Gregorian events in this calendar can be edited yet.',
          )
        } else {
          setOriginal(event)
          setDraft({
            title: event.title,
            description: event.description ?? '',
            location: event.location ?? '',
            allDay: event.allDay,
            startDate: dateInput(event.sourceStart),
            startTime: event.sourceStart.time ?? '',
            endDate: dateInput(event.sourceEnd),
            endTime: event.sourceEnd?.time ?? '',
            timeZone: event.timeZone ?? initialDraft().timeZone,
          })
        }
        setLoading(false)
        title.current?.focus()
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return
        setLoading(false)
        setLoadFailed(true)
        setMessage('Unable to load this event. Retry or cancel editing.')
        if (error instanceof ApiError && error.status === 401)
          onSessionExpired()
      })
    return () => controller.abort()
  }, [
    eventId,
    events,
    calendar.id,
    calendar.currentUserRole,
    retry,
    onSessionExpired,
  ])

  useEffect(() => {
    title.current?.focus()
    return () => mutation.current?.abort()
  }, [])
  useEffect(() => {
    if (!dirty) return
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [dirty])

  function change<K extends keyof EventDraft>(field: K, value: EventDraft[K]) {
    setDirty(true)
    setConfirmDiscard(false)
    setDraft((previous) => {
      const next = { ...previous, [field]: value }
      if (field === 'allDay' && value && next.endDate <= next.startDate) {
        const date = new Date(`${next.startDate}T12:00:00Z`)
        if (!Number.isNaN(date.getTime())) {
          date.setUTCDate(date.getUTCDate() + 1)
          next.endDate = date.toISOString().slice(0, 10)
        }
      }
      return next
    })
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (
      mutation.current ||
      blocked ||
      loading ||
      loadFailed ||
      (eventId && !original) ||
      calendar.currentUserRole === 'VIEWER'
    )
      return
    const result = eventRequest(draft, calendar.id)
    setErrors(result.errors)
    setMessage('')
    if (Object.keys(result.errors).length) {
      setMessage('Check the highlighted event fields.')
      return
    }
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    try {
      const options = { signal: controller.signal }
      const saved =
        eventId && original
          ? await events.updateEvent(
              eventId,
              { ...result.request, version: original.version },
              options,
            )
          : await events.createEvent(result.request, options)
      if (controller.signal.aborted) return
      setDirty(false)
      onCreated(saved)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError) {
        if (error.status === 401) {
          setBlocked(true)
          setMessage('Your session has expired. Sign in again to continue.')
          onSessionExpired()
        } else if (error.status === 409) {
          setBlocked(true)
          setMessage(
            'This event changed while you were editing. Your changes have not been saved. Cancel and reopen the event to load the latest version.',
          )
        } else if (error.status === 403 || error.status === 404) {
          setBlocked(true)
          setNeedsRefresh(true)
          setMessage(
            'This event or calendar is no longer available for saving. Refresh your calendars.',
          )
        } else if (
          error.status === 400 &&
          error.body &&
          typeof error.body === 'object'
        ) {
          const body = error.body as { fieldErrors?: unknown }
          const fieldErrors = body.fieldErrors
          if (fieldErrors && typeof fieldErrors === 'object') {
            setErrors(
              Object.fromEntries(
                Object.entries(fieldErrors).filter(
                  (entry): entry is [string, string] =>
                    typeof entry[1] === 'string',
                ),
              ),
            )
          }
          setMessage(
            'The event was not saved. Check the event fields and try again.',
          )
        } else setMessage('The event was not saved. Please try again.')
      } else
        setMessage(
          'Unable to reach the server. Your event details are still here; please try again.',
        )
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null
        setBusy(false)
      }
    }
  }

  if (calendar.currentUserRole === 'VIEWER') return null
  function error(field: string) {
    return errors[field] ? (
      <p id={`${id}-${field}-error`} className="event-field-error">
        {errors[field]}
      </p>
    ) : null
  }
  function describedBy(field: string) {
    return errors[field] ? `${id}-${field}-error` : undefined
  }

  return (
    <form
      className="event-editor"
      aria-label={eventId ? 'Edit event' : 'Create event'}
      aria-busy={busy || loading}
      onSubmit={save}
      noValidate
    >
      <h3>{eventId ? 'Edit event' : 'Create an event'}</h3>
      <p className="event-editor-calendar">
        <span
          className="color-dot"
          style={{ backgroundColor: calendar.color }}
          aria-hidden="true"
        />
        In {calendar.name}. Dates use the Gregorian calendar.
      </p>
      {loading && <p role="status">Loading event…</p>}
      {message && (
        <div role="alert" className="error">
          <p>{message}</p>
          {loadFailed && (
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                setLoading(true)
                setLoadFailed(false)
                setMessage('')
                setRetry((value) => value + 1)
              }}
            >
              Retry loading event
            </button>
          )}
          {needsRefresh && (
            <button type="button" onClick={onRefreshCalendars}>
              Refresh calendars
            </button>
          )}
        </div>
      )}
      <fieldset disabled={busy || blocked || loading || loadFailed}>
        <label htmlFor={`${id}-title`}>Event title</label>
        <input
          ref={title}
          className="event-title-input"
          placeholder="Add title"
          id={`${id}-title`}
          value={draft.title}
          onChange={(event) => change('title', event.target.value)}
          maxLength={255}
          required
          aria-invalid={!!errors.title}
          aria-describedby={describedBy('title')}
        />
        {error('title')}
        <label htmlFor={`${id}-description`}>Description</label>
        <textarea
          id={`${id}-description`}
          value={draft.description}
          onChange={(event) => change('description', event.target.value)}
          rows={3}
        />
        <label htmlFor={`${id}-location`}>Location</label>
        <input
          id={`${id}-location`}
          value={draft.location}
          onChange={(event) => change('location', event.target.value)}
          maxLength={255}
          aria-invalid={!!errors.location}
          aria-describedby={describedBy('location')}
        />
        {error('location')}
        <label className="event-checkbox">
          <input
            type="checkbox"
            checked={draft.allDay}
            onChange={(event) => change('allDay', event.target.checked)}
          />
          All-day event
        </label>
        <div className="event-date-grid">
          <div>
            <label htmlFor={`${id}-start-date`}>Start date</label>
            <input
              id={`${id}-start-date`}
              type="date"
              value={draft.startDate}
              onChange={(event) => change('startDate', event.target.value)}
              required
              aria-invalid={!!errors.sourceStart}
              aria-describedby={describedBy('sourceStart')}
            />
          </div>
          {!draft.allDay && (
            <div>
              <label htmlFor={`${id}-start-time`}>Start time</label>
              <input
                id={`${id}-start-time`}
                type={
                  (draft.startTime.split('.')[1]?.length ?? 0) > 3
                    ? 'text'
                    : 'time'
                }
                step="0.001"
                value={draft.startTime}
                onChange={(event) => change('startTime', event.target.value)}
                required
                aria-invalid={!!errors.sourceStart}
                aria-describedby={describedBy('sourceStart')}
              />
            </div>
          )}
        </div>
        {error('sourceStart')}
        <div className="event-date-grid">
          <div>
            <label htmlFor={`${id}-end-date`}>
              {draft.allDay ? 'End date (exclusive)' : 'End date'}
            </label>
            <input
              id={`${id}-end-date`}
              type="date"
              value={draft.endDate}
              onChange={(event) => change('endDate', event.target.value)}
              aria-invalid={!!errors.sourceEnd}
              aria-describedby={describedBy('sourceEnd')}
            />
          </div>
          {!draft.allDay && (
            <div>
              <label htmlFor={`${id}-end-time`}>End time</label>
              <input
                id={`${id}-end-time`}
                type={
                  (draft.endTime.split('.')[1]?.length ?? 0) > 3
                    ? 'text'
                    : 'time'
                }
                step="0.001"
                value={draft.endTime}
                onChange={(event) => change('endTime', event.target.value)}
                aria-invalid={!!errors.sourceEnd}
                aria-describedby={describedBy('sourceEnd')}
              />
            </div>
          )}
        </div>
        <p className="muted">
          {draft.allDay
            ? 'The end date is the first day after the event. Leave it blank for a one-day event.'
            : 'For an event without an end time, leave both end fields blank.'}
        </p>
        {error('sourceEnd')}
        {!draft.allDay && (
          <>
            <label htmlFor={`${id}-zone`}>Time zone</label>
            <input
              id={`${id}-zone`}
              value={draft.timeZone}
              onChange={(event) => change('timeZone', event.target.value)}
              placeholder="e.g. America/New_York"
              required
              aria-invalid={!!errors.timeZone}
              aria-describedby={describedBy('timeZone')}
            />
            {error('timeZone')}
          </>
        )}
      </fieldset>
      <div className="actions">
        <button
          className="primary"
          type="submit"
          disabled={busy || blocked || loading || loadFailed}
        >
          {busy ? 'Saving event…' : 'Save event'}
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => (dirty ? setConfirmDiscard(true) : onCancel())}
        >
          Cancel event
        </button>
      </div>
      {confirmDiscard && (
        <section className="delete-confirm" aria-label="Discard event changes">
          <p>Discard these unsaved event changes?</p>
          <div className="actions">
            <button type="button" onClick={onCancel}>
              Discard event
            </button>
            <button type="button" onClick={() => setConfirmDiscard(false)}>
              Keep editing
            </button>
          </div>
        </section>
      )}
    </form>
  )
}
