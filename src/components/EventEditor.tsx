import { useEffect, useId, useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import {
  Body1,
  Button,
  Caption1,
  Checkbox,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogTitle,
  Field,
  Input,
  Label,
  type FieldProps,
  Spinner,
  Subtitle2,
  Textarea,
  Title3,
  ToggleButton,
} from '@fluentui/react-components'
import Icon from './Icons'
import Modal from './Modal'
import SourceDateInput from './SourceDateInput'
import { ChoiceDropdown, DangerButton, ErrorBar } from './ui'
import type { ChoiceOption } from './ui'
import { calendarNames } from '../lib/calendar-systems'
import { api, ApiError, createEventApi } from '../lib/api'
import type { EventModel, SourceDateDto } from '../lib/api'
import type {
  CalendarSystem,
  RecurrenceFrequency,
  RecurrencePreviewOccurrence,
} from '../lib/api/events'
import type { Calendar } from '../lib/api/calendars'
import { eventRequest, weekdays } from '../lib/event-form'
import type { EventDraft, EventFieldErrors } from '../lib/event-form'

/** One-letter labels for `weekdays` (Monday first); R and U keep Thursday and Sunday distinct. */
const WEEKDAY_LETTERS = ['M', 'T', 'W', 'R', 'F', 'S', 'U']
const REPEAT_OPTIONS: ChoiceOption[] = [
  { value: '', label: 'Does not repeat' },
  { value: 'DAILY', label: 'Daily' },
  { value: 'WEEKLY', label: 'Weekly' },
  { value: 'SELECTED_DAYS', label: 'Selected weekdays' },
  { value: 'MONTHLY', label: 'Monthly' },
  { value: 'YEARLY', label: 'Yearly' },
]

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
    sourceSystem: 'GREGORIAN',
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
  calendarOptions,
  onCalendarChange,
}: {
  calendar: Calendar
  accessToken: string
  eventId?: string
  /** Prefills the dates of a new event (ignored when editing). */
  initialSlot?: EventSlot
  /** Calendars a new event may be saved to; shows a picker when there are several. */
  calendarOptions?: Calendar[]
  onCalendarChange?: (calendarId: string) => void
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
  const [preview, setPreview] = useState<RecurrencePreviewOccurrence[] | null>(
    null,
  )
  const [previewBusy, setPreviewBusy] = useState(false)
  const [previewError, setPreviewError] = useState('')
  const previewRequest = useRef<AbortController | null>(null)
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
        if (event.calendarId !== calendar.id) {
          setBlocked(true)
          setMessage('This event does not belong to the selected calendar.')
        } else {
          setOriginal(event)
          setDraft({
            sourceSystem: event.sourceSystem,
            title: event.title,
            description: event.description ?? '',
            location: event.location ?? '',
            allDay: event.allDay,
            startDate: dateInput(event.sourceStart),
            startTime: event.sourceStart.time ?? '',
            endDate: dateInput(event.sourceEnd),
            endTime: event.sourceEnd?.time ?? '',
            timeZone: event.timeZone ?? initialDraft().timeZone,
            repeat: event.recurrence?.frequency ?? '',
            repeatInterval: String(event.recurrence?.interval ?? 1),
            repeatDays: event.recurrence?.daysOfWeek ?? [],
            repeatCount:
              event.recurrence?.occurrenceCount == null
                ? ''
                : String(event.recurrence.occurrenceCount),
            repeatUntil: dateInput(event.recurrence?.endDate),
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
    return () => {
      mutation.current?.abort()
      previewRequest.current?.abort()
    }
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
    clearPreview()
    setDirty(true)
    setConfirmDiscard(false)
    setDraft((previous) => {
      const next = { ...previous, [field]: value }
      if (field === 'repeat' && value && !previous.repeat) {
        next.repeatInterval = previous.repeatInterval || '1'
        next.repeatCount = previous.repeatCount || '10'
      }
      if (field === 'sourceSystem' && value !== previous.sourceSystem) {
        next.startDate = ''
        next.endDate = ''
        next.repeatUntil = ''
        next.repeatDays = []
      }
      if (field === 'allDay' && value && next.endDate <= next.startDate) {
        if (next.sourceSystem && next.sourceSystem !== 'GREGORIAN') {
          next.endDate = ''
          return next
        }
        const date = new Date(`${next.startDate}T12:00:00Z`)
        if (!Number.isNaN(date.getTime())) {
          date.setUTCDate(date.getUTCDate() + 1)
          next.endDate = date.toISOString().slice(0, 10)
        }
      }
      return next
    })
  }

  function clearPreview() {
    previewRequest.current?.abort()
    previewRequest.current = null
    setPreviewBusy(false)
    setPreview(null)
    setPreviewError('')
  }

  async function previewRecurrence() {
    if (
      previewRequest.current ||
      mutation.current ||
      blocked ||
      loading ||
      loadFailed
    )
      return
    const { request, errors } = eventRequest(draft, calendar.id)
    setErrors(errors)
    if (Object.keys(errors).length) return
    const controller = new AbortController()
    previewRequest.current = controller
    setPreview(null)
    setPreviewError('')
    setPreviewBusy(true)
    try {
      const result = await events.previewRecurrence(
        {
          allDay: request.allDay,
          timeZone: request.allDay ? 'UTC' : request.timeZone!,
          sourceSystem: request.sourceSystem,
          sourceStart: request.sourceStart,
          sourceEnd: request.sourceEnd ?? request.sourceStart,
          recurrence: request.recurrence,
        },
        { signal: controller.signal },
      )
      if (!controller.signal.aborted) setPreview(result)
    } catch (error) {
      if (controller.signal.aborted) return
      if (error instanceof ApiError && error.status === 401) {
        setBlocked(true)
        onSessionExpired()
      }
      const reason =
        error instanceof ApiError &&
        error.body &&
        typeof error.body === 'object'
          ? (error.body as { message?: unknown }).message
          : undefined
      setPreviewError(
        typeof reason === 'string'
          ? reason
          : 'Unable to preview occurrences. Try again.',
      )
    } finally {
      if (!controller.signal.aborted) {
        previewRequest.current = null
        setPreviewBusy(false)
      }
    }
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
    clearPreview()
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
      <Caption1
        as="p"
        id={`${id}-${field}-error`}
        className="event-field-error"
      >
        {errors[field]}
      </Caption1>
    ) : null
  }
  /** Fluent Field validation props; the summary banner is the only alert. */
  function fieldError(
    field: string,
  ): Pick<FieldProps, 'validationMessage' | 'validationState'> {
    return errors[field]
      ? {
          validationMessage: {
            children: errors[field],
            role: undefined,
            className: 'event-field-error',
          },
          validationState: 'error',
        }
      : { validationState: 'none' }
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
      <Title3 as="h3" className="event-editor-heading">
        {eventId ? 'Edit event' : 'Create an event'}
      </Title3>
      {!eventId && calendarOptions && calendarOptions.length > 1 && (
        <div className="event-calendar-picker">
          <Label htmlFor={`${id}-calendar`} className="sr-only">
            Calendar
          </Label>
          <ChoiceDropdown
            id={`${id}-calendar`}
            value={calendar.id}
            disabled={busy}
            onValueChange={(value) => onCalendarChange?.(value)}
            options={calendarOptions.map((option) => ({
              value: option.id,
              label: option.name,
              media: (
                <span
                  className="color-dot option-dot"
                  style={{ backgroundColor: option.color }}
                  aria-hidden="true"
                />
              ),
            }))}
          />
        </div>
      )}
      <Caption1 as="p" className="event-editor-calendar">
        <span
          className="color-dot"
          style={{ backgroundColor: calendar.color }}
          aria-hidden="true"
        />
        In {calendar.name}. Dates use{' '}
        {calendarNames[draft.sourceSystem ?? 'GREGORIAN']}.
      </Caption1>
      {original?.recurrence && (
        <Caption1 as="p" className="muted">
          Changes apply to the entire recurring series.
        </Caption1>
      )}
      {loading && (
        <div role="status">
          <Spinner size="tiny" label="Loading event…" />
        </div>
      )}
      {message && (
        <ErrorBar
          actions={
            (loadFailed || needsRefresh) && (
              <>
                {loadFailed && (
                  <Button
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
                  </Button>
                )}
                {needsRefresh && (
                  <Button type="button" onClick={onRefreshCalendars}>
                    Refresh calendars
                  </Button>
                )}
              </>
            )
          }
        >
          {message}
        </ErrorBar>
      )}
      <fieldset
        className="plain-fieldset event-fields"
        disabled={busy || blocked || loading || loadFailed}
      >
        <Field label="Event title" {...fieldError('title')}>
          <Input
            ref={title}
            required
            className="event-title-input"
            appearance="filled-darker"
            size="large"
            placeholder="Add title"
            id={`${id}-title`}
            value={draft.title}
            onChange={(_, data) => change('title', data.value)}
            maxLength={255}
          />
        </Field>
        <Field label="Description">
          <Textarea
            id={`${id}-description`}
            value={draft.description}
            onChange={(_, data) => change('description', data.value)}
            rows={3}
            resize="vertical"
          />
        </Field>
        <Field label="Location" {...fieldError('location')}>
          <Input
            id={`${id}-location`}
            value={draft.location}
            onChange={(_, data) => change('location', data.value)}
            maxLength={255}
            contentBefore={<Icon name="location" size={14} />}
          />
        </Field>
        <Field
          label="Calendar system"
          hint="Changing calendar system clears the dates; enter them in the new system. Source dates are preserved when saved."
          {...fieldError('sourceSystem')}
        >
          <ChoiceDropdown
            id={`${id}-system`}
            value={draft.sourceSystem ?? 'GREGORIAN'}
            onValueChange={(value) =>
              change('sourceSystem', value as CalendarSystem)
            }
            options={Object.entries(calendarNames).map(([system, name]) => ({
              value: system,
              label: name,
            }))}
          />
        </Field>
        {draft.sourceSystem === 'HIJRI' && (
          <Caption1 as="p" className="muted">
            Uses the Umm al-Qura calendar. The server validates supported years
            and 29/30-day month lengths.
          </Caption1>
        )}
        {draft.sourceSystem === 'MALAYALAM' && (
          <Caption1 as="p" className="muted">
            Use the current Kollam year, with Chingam as month 1. The Malayali
            variant may differ from a printed Kerala almanac. Months may have
            day 32.
          </Caption1>
        )}
        <Checkbox
          className="event-checkbox"
          label="All-day event"
          checked={draft.allDay}
          onChange={(_, data) => change('allDay', data.checked === true)}
        />
        <div className="event-date-grid">
          <div>
            <SourceDateInput
              id={`${id}-start-date`}
              label="Start date"
              value={draft.startDate}
              system={draft.sourceSystem ?? 'GREGORIAN'}
              onChange={(value) => change('startDate', value)}
              required
              invalid={!!errors.sourceStart}
              describedBy={describedBy('sourceStart')}
            />
          </div>
          {!draft.allDay && (
            <div className="field-column">
              <Label htmlFor={`${id}-start-time`}>Start time</Label>
              <Input
                id={`${id}-start-time`}
                type={
                  (draft.startTime.split('.')[1]?.length ?? 0) > 3
                    ? 'text'
                    : 'time'
                }
                step="0.001"
                value={draft.startTime}
                onChange={(_, data) => change('startTime', data.value)}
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
            <SourceDateInput
              id={`${id}-end-date`}
              label={draft.allDay ? 'End date (exclusive)' : 'End date'}
              value={draft.endDate}
              system={draft.sourceSystem ?? 'GREGORIAN'}
              onChange={(value) => change('endDate', value)}
              invalid={!!errors.sourceEnd}
              describedBy={describedBy('sourceEnd')}
            />
          </div>
          {!draft.allDay && (
            <div className="field-column">
              <Label htmlFor={`${id}-end-time`}>End time</Label>
              <Input
                id={`${id}-end-time`}
                type={
                  (draft.endTime.split('.')[1]?.length ?? 0) > 3
                    ? 'text'
                    : 'time'
                }
                step="0.001"
                value={draft.endTime}
                onChange={(_, data) => change('endTime', data.value)}
                aria-invalid={!!errors.sourceEnd}
                aria-describedby={describedBy('sourceEnd')}
              />
            </div>
          )}
        </div>
        <Caption1 as="p" className="muted">
          {draft.allDay
            ? 'The end date is the first day after the event. Leave it blank for a one-day event.'
            : 'For an event without an end time, leave both end fields blank.'}
        </Caption1>
        {error('sourceEnd')}
        {!draft.allDay && (
          <div className="field-column">
            <Label htmlFor={`${id}-zone`}>Time zone</Label>
            <Input
              id={`${id}-zone`}
              value={draft.timeZone}
              onChange={(_, data) => change('timeZone', data.value)}
              placeholder="e.g. America/New_York"
              required
              contentBefore={<Icon name="clock" size={14} />}
              aria-invalid={!!errors.timeZone}
              aria-describedby={describedBy('timeZone')}
            />
            {error('timeZone')}
          </div>
        )}
        <fieldset
          className="plain-fieldset recurrence-fields"
          aria-describedby={describedBy('recurrence')}
        >
          <legend>
            <Subtitle2>Recurrence</Subtitle2>
          </legend>
          <div className="field-column">
            <Label htmlFor={`${id}-repeat`}>Repeat</Label>
            <ChoiceDropdown
              id={`${id}-repeat`}
              value={draft.repeat ?? ''}
              onValueChange={(value) =>
                change('repeat', value as RecurrenceFrequency | '')
              }
              options={REPEAT_OPTIONS}
            />
          </div>
          {draft.repeat && (
            <>
              <div className="field-column">
                <Label htmlFor={`${id}-interval`}>Repeat interval</Label>
                <Input
                  id={`${id}-interval`}
                  aria-describedby={`${id}-interval-unit`}
                  type="number"
                  min="1"
                  step="1"
                  value={draft.repeatInterval ?? '1'}
                  onChange={(_, data) => change('repeatInterval', data.value)}
                />
              </div>
              <Caption1 id={`${id}-interval-unit`}>
                {/* IU1: yearly; IU2: monthly; IU3: daily. Each ternary has one condition. */}
                {draft.repeat === 'YEARLY'
                  ? 'Interval in years of the selected calendar'
                  : draft.repeat === 'MONTHLY'
                    ? 'Interval in months of the selected calendar'
                    : draft.repeat === 'DAILY'
                      ? 'Interval in days'
                      : 'Interval in weeks'}
              </Caption1>
              {draft.repeat === 'SELECTED_DAYS' && (
                <fieldset className="plain-fieldset weekday-toggles">
                  <legend>
                    <Label>Weekdays</Label>
                  </legend>
                  <div className="weekday-toggle-row">
                    {weekdays.map((day, index) => {
                      const dayName = day[0] + day.slice(1).toLowerCase()
                      const checked = draft.repeatDays?.includes(day) ?? false
                      return (
                        <ToggleButton
                          key={day}
                          type="button"
                          shape="circular"
                          appearance={checked ? 'primary' : 'secondary'}
                          className="weekday-toggle"
                          aria-label={dayName}
                          title={dayName}
                          checked={checked}
                          onClick={() =>
                            change(
                              'repeatDays',
                              checked
                                ? (draft.repeatDays ?? []).filter(
                                    (value) => value !== day,
                                  )
                                : [...(draft.repeatDays ?? []), day],
                            )
                          }
                        >
                          {WEEKDAY_LETTERS[index]}
                        </ToggleButton>
                      )
                    })}
                  </div>
                </fieldset>
              )}
              <div className="field-column">
                <Label htmlFor={`${id}-count`}>Occurrence count</Label>
                <Input
                  id={`${id}-count`}
                  type="number"
                  min="1"
                  step="1"
                  value={draft.repeatCount ?? ''}
                  onChange={(_, data) => change('repeatCount', data.value)}
                />
              </div>
              <SourceDateInput
                id={`${id}-until`}
                label="Repeat until (inclusive)"
                value={draft.repeatUntil ?? ''}
                system={draft.sourceSystem ?? 'GREGORIAN'}
                onChange={(value) => change('repeatUntil', value)}
                invalid={!!errors.recurrence}
                describedBy={describedBy('recurrence')}
              />
              <Caption1 as="p" className="muted">
                Enter a count, an end date, or both. The earlier limit wins. The
                first event counts; monthly and yearly repeats use the selected
                calendar and skip dates that do not exist. Weekdays refer to the
                actual day of the week after conversion.
              </Caption1>
              <Button
                type="button"
                className="preview-button"
                disabled={previewBusy}
                icon={previewBusy ? <Spinner size="tiny" /> : undefined}
                onClick={previewRecurrence}
              >
                {previewBusy ? 'Loading preview...' : 'Preview recurrence'}
              </Button>
            </>
          )}
          {error('recurrence')}
        </fieldset>
      </fieldset>
      {previewError && <ErrorBar>{previewError}</ErrorBar>}
      {preview && (
        <section aria-label="Recurrence preview" className="recurrence-preview">
          <Body1 as="p">
            {preview.length} occurrences. Preview does not save changes.
          </Body1>
          <ol>
            {preview.slice(0, 20).map((occurrence) => (
              <li key={occurrence.gregorianStart}>
                {occurrence.sourceDate && occurrence.sourceSystem && (
                  <span>
                    {calendarNames[occurrence.sourceSystem]}{' '}
                    {dateInput(occurrence.sourceDate)} →{' '}
                  </span>
                )}
                {occurrence.allDay
                  ? occurrence.gregorianStart.slice(0, 10)
                  : new Date(occurrence.gregorianStart).toLocaleString(
                      undefined,
                      { timeZone: draft.timeZone.trim() },
                    )}
                {' to '}
                {occurrence.allDay
                  ? `${occurrence.gregorianEnd.slice(0, 10)} (exclusive)`
                  : new Date(occurrence.gregorianEnd).toLocaleString(
                      undefined,
                      { timeZone: draft.timeZone.trim() },
                    )}
              </li>
            ))}
          </ol>
          {preview.length > 20 && (
            <Caption1 as="p">Showing the first 20 occurrences.</Caption1>
          )}
        </section>
      )}
      <div className="actions event-editor-actions">
        <Button
          appearance="primary"
          type="submit"
          disabled={busy || blocked || loading || loadFailed}
        >
          {busy ? 'Saving event…' : 'Save event'}
        </Button>
        <Button
          type="button"
          disabled={busy}
          onClick={() => (dirty ? setConfirmDiscard(true) : onCancel())}
        >
          Cancel event
        </Button>
      </div>
      {confirmDiscard && (
        <Modal
          label="Unsaved changes"
          onDismiss={() => setConfirmDiscard(false)}
        >
          <DialogBody aria-label="Discard event changes">
            <DialogTitle>Discard changes?</DialogTitle>
            <DialogContent>
              <Body1 as="p">Discard these unsaved event changes?</Body1>
            </DialogContent>
            <DialogActions>
              <Button type="button" onClick={() => setConfirmDiscard(false)}>
                Keep editing
              </Button>
              <DangerButton type="button" onClick={onCancel}>
                Discard event
              </DangerButton>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}
    </form>
  )
}
