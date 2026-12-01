import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { api, ApiError, createEventApi } from '../lib/api'
import type { EventModel } from '../lib/api'
import type { Calendar } from '../lib/api/calendars'
import { eventRequest } from '../lib/event-form'
import type { EventDraft, EventFieldErrors } from '../lib/event-form'

function initialDraft(): EventDraft {
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  return {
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
}

export default function EventEditor({
  calendar,
  accessToken,
  onCreated,
  onCancel,
  onSessionExpired,
  onRefreshCalendars,
}: {
  calendar: Calendar
  accessToken: string
  onCreated: (event: EventModel) => void
  onCancel: () => void
  onSessionExpired: () => void
  onRefreshCalendars: () => void
}) {
  const events = useMemo(
    () => createEventApi(api, async () => accessToken),
    [accessToken],
  )
  const [draft, setDraft] = useState(initialDraft)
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
    if (mutation.current || blocked || calendar.currentUserRole === 'VIEWER')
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
      const saved = await events.createEvent(result.request, {
        signal: controller.signal,
      })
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
        } else if (error.status === 403 || error.status === 404) {
          setBlocked(true)
          setNeedsRefresh(true)
          setMessage(
            'This calendar is no longer available for creating events. Refresh your calendars.',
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
      aria-label="Create event"
      aria-busy={busy}
      onSubmit={save}
      noValidate
    >
      <h3>Create an event</h3>
      <p>In {calendar.name}. Dates use the Gregorian calendar.</p>
      {message && (
        <div role="alert" className="error">
          <p>{message}</p>
          {needsRefresh && (
            <button type="button" onClick={onRefreshCalendars}>
              Refresh calendars
            </button>
          )}
        </div>
      )}
      <fieldset disabled={busy || blocked}>
        <label htmlFor={`${id}-title`}>Event title</label>
        <input
          ref={title}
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
                type="time"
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
                type="time"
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
        <button className="primary" type="submit" disabled={busy || blocked}>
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
          <p>Discard this unsaved event?</p>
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
