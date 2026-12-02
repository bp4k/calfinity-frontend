import CalendarSubscriptions from '../components/CalendarSubscriptions'
import CalendarDisplay from '../calendar/CalendarWorkspace'
import type { SlotSelection } from '../calendar/CalendarWorkspace'
import MiniMonth from '../calendar/MiniMonth'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SharingPanel from '../components/SharingPanel'
import EventEditor from '../components/EventEditor'
import InvitationInbox from '../components/InvitationInbox'
import LeaveCalendar from '../components/LeaveCalendar'
import CalDavSettings from '../components/CalDavSettings'
import Icon from '../components/Icons'
import Modal from '../components/Modal'
import { addHours, isToday, startOfHour } from 'date-fns'
import type { CSSProperties, FormEvent } from 'react'
import type { View } from 'react-big-calendar'
import { api, ApiError, createEventApi } from '../lib/api'
import { createCalendarApi } from '../lib/api/calendars'
import type { Calendar, CalendarType } from '../lib/api/calendars'

interface Failure {
  message: string
  status?: number
}
function failure(error: unknown): Failure {
  const status = error instanceof ApiError ? error.status : undefined
  const messages: Record<number, string> = {
    400: 'Check the calendar name and color, then try again.',
    401: 'Your session has expired. Sign in again to continue.',
    403: 'You no longer have permission to perform this action. Refresh your calendars.',
    404: 'This calendar is no longer available. Refresh your calendars.',
    409: 'A personal calendar already exists. Choose Group or edit your existing calendar.',
  }
  return {
    status,
    message:
      (status && messages[status]) ||
      'Unable to reach your calendars. Please try again.',
  }
}

/** Default slot for the Create button: the next hour today, or 9 AM on another focused day. */
function defaultSlot(focus: Date): SlotSelection {
  const start = isToday(focus)
    ? addHours(startOfHour(new Date()), 1)
    : new Date(focus.getFullYear(), focus.getMonth(), focus.getDate(), 9)
  return { start, end: addHours(start, 1), allDay: false }
}

export default function CalendarWorkspace({
  accessToken,
  onLogin,
  sidebarOpen = true,
  onSidebarClose,
}: {
  accessToken: string
  onLogin: () => void
  sidebarOpen?: boolean
  onSidebarClose?: () => void
}) {
  const [focusDate, setFocusDate] = useState(() => new Date())
  const [calendarView, setCalendarView] = useState<View>('week')
  const [slotDraft, setSlotDraft] = useState<SlotSelection | null>(null)
  const calendarsApi = useMemo(
    () => createCalendarApi(api, accessToken),
    [accessToken],
  )
  const [calendars, setCalendars] = useState<Calendar[]>([])
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<Failure | null>(null)
  const [actionError, setActionError] = useState<Failure | null>(null)
  const [reload, setReload] = useState(0)
  const [editor, setEditor] = useState<'create' | 'edit' | null>(null)
  const [name, setName] = useState('')
  const [color, setColor] = useState('#4285F4')
  const [type, setType] = useState<CalendarType>('PERSONAL')
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [eventToDelete, setEventToDelete] = useState<{
    id: string
    title: string
    calendarId: string
  } | null>(null)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [sessionExpired, setSessionExpired] = useState(false)
  const [sharingOpen, setSharingOpen] = useState(false)
  const [eventEditorOpen, setEventEditorOpen] = useState(false)
  const [editingEventId, setEditingEventId] = useState<string | undefined>()
  const [eventRevision, setEventRevision] = useState(0)
  const handleSessionExpired = useCallback(() => {
    setSessionExpired(true)
    setActionError({
      status: 401,
      message: 'Your session has expired. Sign in again to continue.',
    })
  }, [])
  const mutation = useRef<AbortController | null>(null)
  const formHeading = useRef<HTMLHeadingElement>(null)
  const selected = calendars.find((calendar) => calendar.id === selectedId)
  const expired =
    sessionExpired || loadError?.status === 401 || actionError?.status === 401
  const unavailable = actionError?.status === 403 || actionError?.status === 404
  const hasPersonal = calendars.some(
    (calendar) =>
      calendar.type === 'PERSONAL' && calendar.currentUserRole === 'OWNER',
  )

  useEffect(() => {
    const controller = new AbortController()
    calendarsApi
      .list(controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return
        setCalendars(result)
        setSelectedId((previous) =>
          result.some((calendar) => calendar.id === previous)
            ? previous
            : (result[0]?.id ?? null),
        )
        setLoading(false)
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setLoadError(failure(error))
          if (error instanceof ApiError && error.status === 401)
            setSessionExpired(true)
          setLoading(false)
        }
      })
    return () => controller.abort()
  }, [calendarsApi, reload])

  useEffect(() => () => mutation.current?.abort(), [])
  useEffect(() => {
    if (editor) formHeading.current?.focus()
  }, [editor])
  useEffect(() => {
    if (!notice) return
    const timer = window.setTimeout(() => setNotice(''), 6000)
    return () => window.clearTimeout(timer)
  }, [notice])

  function openEventEditor(eventId?: string, slot?: SlotSelection) {
    setEventToDelete(null)
    setEditingEventId(eventId)
    setSlotDraft(eventId ? null : (slot ?? null))
    setEventEditorOpen(true)
    setSharingOpen(false)
    setConfirmDelete(false)
    setNotice('')
  }
  function closeEventEditor() {
    setEventEditorOpen(false)
    setSlotDraft(null)
  }

  function refresh() {
    setEventToDelete(null)
    setEventEditorOpen(false)
    setLoading(true)
    setSharingOpen(false)
    setLoadError(null)
    setActionError(null)
    setEditor(null)
    setConfirmDelete(false)
    setNotice('')
    setReload((value) => value + 1)
  }
  function openEditor(mode: 'create' | 'edit') {
    setEventToDelete(null)
    setEditor(mode)
    setSharingOpen(false)
    setConfirmDelete(false)
    setActionError(null)
    setNotice('')
    setName(mode === 'edit' && selected ? selected.name : '')
    setColor(mode === 'edit' && selected ? selected.color : '#4285F4')
    setType(hasPersonal ? 'GROUP' : 'PERSONAL')
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (mutation.current || expired || unavailable) return
    if (
      !name.trim() ||
      name.trim().length > 255 ||
      !/^#[0-9a-fA-F]{6}$/.test(color)
    ) {
      setActionError({
        message:
          'Enter a name of 1–255 characters and a color such as #4285F4.',
      })
      return
    }
    if (editor === 'edit' && selected?.currentUserRole !== 'OWNER') return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setActionError(null)
    try {
      const calendar =
        editor === 'edit' && selected
          ? await calendarsApi.update(
              selected.id,
              { name: name.trim(), color },
              controller.signal,
            )
          : await calendarsApi.create(
              { name: name.trim(), color, type },
              controller.signal,
            )
      if (controller.signal.aborted) return
      setCalendars((previous) => [
        ...previous.filter((item) => item.id !== calendar.id),
        calendar,
      ])
      setSelectedId(calendar.id)
      setSharingOpen(false)
      setNotice(editor === 'edit' ? 'Calendar updated.' : 'Calendar created.')
      setEditor(null)
    } catch (error) {
      if (!controller.signal.aborted) {
        setActionError(failure(error))
        if (error instanceof ApiError && error.status === 401)
          setSessionExpired(true)
      }
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null
        setBusy(false)
      }
    }
  }
  async function remove() {
    if (
      mutation.current ||
      !selected ||
      selected.currentUserRole !== 'OWNER' ||
      expired ||
      unavailable
    )
      return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setActionError(null)
    try {
      await calendarsApi.delete(selected.id, controller.signal)
      if (controller.signal.aborted) return
      const remaining = calendars.filter(
        (calendar) => calendar.id !== selected.id,
      )
      setCalendars(remaining)
      setSelectedId(remaining[0]?.id ?? null)
      setConfirmDelete(false)
      setNotice('Calendar deleted.')
    } catch (error) {
      if (!controller.signal.aborted) {
        setActionError(failure(error))
        if (error instanceof ApiError && error.status === 401)
          setSessionExpired(true)
      }
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null
        setBusy(false)
      }
    }
  }

  async function removeEvent() {
    if (
      mutation.current ||
      !eventToDelete ||
      !selected ||
      eventToDelete.calendarId !== selected.id ||
      selected.currentUserRole === 'VIEWER' ||
      expired ||
      unavailable
    )
      return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setActionError(null)
    try {
      await createEventApi(api, async () => accessToken).deleteEvent(
        eventToDelete.id,
        { signal: controller.signal },
      )
      if (controller.signal.aborted) return
      setEventToDelete(null)
      setEventRevision((value) => value + 1)
      setNotice('Event deleted.')
    } catch (error) {
      if (controller.signal.aborted) return
      const status = error instanceof ApiError ? error.status : undefined
      setActionError({
        status,
        message:
          status === 401 || status === 403
            ? failure(error).message
            : status === 404
              ? 'This event or calendar is no longer available. Refresh your calendars.'
              : 'The event could not be deleted. Refresh the calendar to check its current state before retrying.',
      })
      if (status === 401) setSessionExpired(true)
    } finally {
      if (!controller.signal.aborted) {
        mutation.current = null
        setBusy(false)
      }
    }
  }

  const canEditEvents = !!selected && selected.currentUserRole !== 'VIEWER'
  const showSharing =
    canEditEvents && !expired && !unavailable && !eventEditorOpen
  const activeModal =
    selected && eventToDelete?.calendarId === selected.id
      ? 'event-delete'
      : selected && confirmDelete && selected.currentUserRole === 'OWNER'
        ? 'calendar-delete'
        : editor
          ? 'calendar-form'
          : selected && eventEditorOpen
            ? 'event-editor'
            : null
  // Show failures where the person is looking: inside an open dialog, otherwise above the calendar.
  const errorBanner = (loadError || actionError) && (
    <div className="error" role="alert">
      <p>{(loadError || actionError)?.message}</p>
      {expired ? (
        <button onClick={onLogin}>Sign in again</button>
      ) : loadError ? (
        <button onClick={refresh}>Retry loading calendars</button>
      ) : unavailable ? (
        <button disabled={busy} onClick={refresh}>
          Refresh calendars to continue
        </button>
      ) : null}
    </div>
  )
  function closeCalendarForm() {
    setEditor(null)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
  }
  function keepCalendar() {
    setConfirmDelete(false)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
  }

  return (
    <section
      className={`workspace${sidebarOpen ? '' : ' sidebar-collapsed'}`}
      aria-label="Calendar workspace"
      aria-busy={loading || busy}
    >
      <aside
        id="calendar-sidebar"
        className="sidebar"
        aria-label="Calendar navigation"
        inert={!sidebarOpen}
      >
        <div className="sidebar-inner">
          {canEditEvents && (
            <button
              className="create-button"
              disabled={busy || expired || unavailable || eventEditorOpen}
              title="Create an event in the selected calendar"
              onClick={() => openEventEditor(undefined, defaultSlot(focusDate))}
            >
              <Icon name="add" size={24} />
              <span>New event</span>
            </button>
          )}
          <MiniMonth value={focusDate} onChange={setFocusDate} />
          <CalDavSettings
            accessToken={accessToken}
            disabled={expired}
            onSessionExpired={handleSessionExpired}
          />
          <div className="sidebar-invitations">
            <InvitationInbox
              accessToken={accessToken}
              disabled={
                loading || busy || expired || !!editor || eventEditorOpen
              }
              onAccepted={refresh}
              onSessionExpired={handleSessionExpired}
              onBusyChange={setBusy}
            />
          </div>
          <div className="sidebar-section-header">
            <span>Calendars</span>
            <button
              className="icon-button small"
              aria-label="Refresh calendars"
              title="Refresh calendars"
              disabled={loading || busy || expired || eventEditorOpen}
              onClick={refresh}
            >
              <Icon name="refresh" size={18} />
            </button>
            <button
              className="icon-button small"
              aria-label="New calendar"
              title="New calendar"
              disabled={
                loading || busy || !!loadError || expired || eventEditorOpen
              }
              onClick={() => openEditor('create')}
            >
              <Icon name="add" size={20} />
            </button>
          </div>
          {!loading && !loadError && (
            <section className="calendar-list" aria-label="Your calendars">
              {(['OWNER', 'SHARED'] as const).map((group) => {
                const members = calendars.filter(
                  (calendar) =>
                    (calendar.currentUserRole === 'OWNER') ===
                    (group === 'OWNER'),
                )
                return (
                  <div key={group} className="calendar-group">
                    <h3>
                      {group === 'OWNER' ? 'My calendars' : 'Shared with me'}
                    </h3>
                    {members.map((calendar) => {
                      const typeLabel =
                        calendar.type === 'PERSONAL' ? 'Personal' : 'Group'
                      const role = calendar.currentUserRole.toLowerCase()
                      return (
                        <button
                          key={calendar.id}
                          className="calendar-item"
                          style={
                            { '--item-color': calendar.color } as CSSProperties
                          }
                          title={`${calendar.name} — ${typeLabel}, ${role}`}
                          disabled={busy || expired || eventEditorOpen}
                          aria-pressed={calendar.id === selectedId}
                          onClick={() => {
                            setSelectedId(calendar.id)
                            setEventToDelete(null)
                            setSharingOpen(false)
                            setEditor(null)
                            setConfirmDelete(false)
                            setActionError((previous) =>
                              previous?.status === 401 ? previous : null,
                            )
                            setNotice('')
                          }}
                        >
                          <span className="calendar-check" aria-hidden="true">
                            <Icon name="check" size={14} />
                          </span>
                          <span className="calendar-item-name">
                            {calendar.name}
                          </span>{' '}
                          <span className="sr-only">
                            {typeLabel} · {role}
                          </span>
                        </button>
                      )
                    })}
                    {!members.length && (
                      <p className="muted">
                        {group === 'OWNER'
                          ? 'No calendars yet.'
                          : 'No shared calendars yet.'}
                      </p>
                    )}
                  </div>
                )
              })}
            </section>
          )}
        </div>
      </aside>
      {sidebarOpen && onSidebarClose && (
        <div
          className="sidebar-scrim"
          aria-hidden="true"
          onClick={onSidebarClose}
        />
      )}

      <div className="workspace-main">
        {!activeModal && errorBanner}
        {loading ? (
          <p role="status" className="workspace-loading">
            Loading calendars…
          </p>
        ) : (
          !loadError &&
          (selected ? (
            <div className="calendar-pane">
              <header className="calendar-header">
                <span
                  className="color-dot large"
                  style={{ backgroundColor: selected.color }}
                  aria-hidden="true"
                />
                <div className="calendar-heading">
                  <h3 className="selected-title">{selected.name}</h3>
                  <p className="calendar-meta">
                    {selected.type === 'PERSONAL'
                      ? 'Personal calendar'
                      : 'Group calendar'}{' '}
                    · Your role:{' '}
                    <strong>{selected.currentUserRole.toLowerCase()}</strong>
                    {selected.currentUserRole !== 'OWNER' && (
                      <span>
                        {' '}
                        · Calendar settings are managed by its owner.
                      </span>
                    )}
                  </p>
                </div>
                <div className="calendar-header-actions">
                  {selected.currentUserRole !== 'OWNER' && (
                    <LeaveCalendar
                      key={selected.id}
                      accessToken={accessToken}
                      calendarId={selected.id}
                      name={selected.name}
                      disabled={
                        loading ||
                        busy ||
                        expired ||
                        unavailable ||
                        !!editor ||
                        eventEditorOpen
                      }
                      onLeft={refresh}
                      onBusyChange={setBusy}
                      onSessionExpired={handleSessionExpired}
                    />
                  )}
                  {showSharing && (
                    <button
                      className={`pill-button${sharingOpen ? ' is-active' : ''}`}
                      aria-expanded={sharingOpen}
                      aria-controls="sharing-panel"
                      onClick={() => setSharingOpen((value) => !value)}
                    >
                      <Icon name="people" size={18} />
                      {sharingOpen
                        ? 'Close sharing'
                        : selected.currentUserRole === 'OWNER'
                          ? 'Manage sharing'
                          : 'View members'}
                    </button>
                  )}
                  {selected.currentUserRole === 'OWNER' && (
                    <>
                      <button
                        className="icon-button"
                        aria-label="Edit calendar"
                        title="Edit calendar"
                        disabled={
                          busy || expired || unavailable || eventEditorOpen
                        }
                        onClick={() => openEditor('edit')}
                      >
                        <Icon name="edit" />
                      </button>
                      <button
                        className="icon-button"
                        aria-label="Delete calendar"
                        title="Delete calendar"
                        disabled={
                          busy || expired || unavailable || eventEditorOpen
                        }
                        onClick={() => {
                          setEventToDelete(null)
                          setConfirmDelete(true)
                          setActionError(null)
                          setNotice('')
                        }}
                      >
                        <Icon name="trash" />
                      </button>
                    </>
                  )}
                </div>
              </header>
              <div className="calendar-body">
                {!expired && !unavailable ? (
                  <CalendarDisplay
                    key={selected.id}
                    accessToken={accessToken}
                    calendarId={selected.id}
                    color={selected.color}
                    refreshKey={eventRevision}
                    onLogin={onLogin}
                    date={focusDate}
                    onDateChange={setFocusDate}
                    view={calendarView}
                    onViewChange={setCalendarView}
                    placeholder={
                      eventEditorOpen && !editingEventId ? slotDraft : null
                    }
                    onSelectSlot={
                      canEditEvents && !eventEditorOpen && !busy
                        ? (slot) => openEventEditor(undefined, slot)
                        : undefined
                    }
                    onEdit={
                      canEditEvents && !eventEditorOpen && !busy
                        ? (eventId) => openEventEditor(eventId)
                        : undefined
                    }
                    onDelete={
                      canEditEvents && !eventEditorOpen && !busy
                        ? (id, title) => {
                            setEventToDelete({
                              id,
                              title,
                              calendarId: selected.id,
                            })
                            setConfirmDelete(false)
                            setSharingOpen(false)
                            setActionError(null)
                            setNotice('')
                          }
                        : undefined
                    }
                  />
                ) : (
                  <div className="calendar-unavailable">
                    <p className="muted">
                      This calendar can’t be shown right now.
                    </p>
                  </div>
                )}
                {showSharing && sharingOpen && (
                  <aside className="side-panel" id="sharing-panel">
                    <SharingPanel
                      key={selected.id}
                      accessToken={accessToken}
                      calendarId={selected.id}
                      role={selected.currentUserRole}
                      onSessionExpired={handleSessionExpired}
                      onRefreshCalendars={refresh}
                    />
                  </aside>
                )}
              </div>
              {selected.currentUserRole === 'OWNER' &&
                !expired &&
                !unavailable && (
                  <div className="calendar-footer-card">
                    <CalendarSubscriptions
                      key={`subscriptions-${selected.id}`}
                      accessToken={accessToken}
                      calendarId={selected.id}
                    />
                  </div>
                )}
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-illustration" aria-hidden="true">
                <Icon name="add" size={40} />
              </div>
              <h3>Your plans start here</h3>
              <p>
                Create your first calendar to organize personal plans or a
                group’s schedule.
              </p>
              <button
                className="primary"
                disabled={expired}
                onClick={() => openEditor('create')}
              >
                Create your first calendar
              </button>
            </div>
          ))
        )}
      </div>

      {activeModal === 'calendar-form' && (
        <Modal label="Calendar settings">
          {errorBanner}
          <form
            className="calendar-form"
            onSubmit={save}
            aria-label={
              editor === 'create' ? 'Create calendar' : 'Edit calendar'
            }
          >
            <h3 ref={formHeading} tabIndex={-1}>
              {editor === 'create' ? 'Create a calendar' : 'Edit calendar'}
            </h3>
            <p className="muted">Choose a name and color to make it yours.</p>
            <fieldset disabled={busy || expired || unavailable}>
              <label htmlFor="calendar-name">Calendar name</label>
              <input
                id="calendar-name"
                value={name}
                onChange={(event) => setName(event.target.value)}
                required
                maxLength={255}
                placeholder="e.g. Family plans"
              />
              {editor === 'create' && (
                <>
                  <label htmlFor="calendar-type">Calendar type</label>
                  <select
                    id="calendar-type"
                    value={type}
                    onChange={(event) =>
                      setType(event.target.value as CalendarType)
                    }
                  >
                    <option value="PERSONAL" disabled={hasPersonal}>
                      Personal
                    </option>
                    <option value="GROUP">Group</option>
                  </select>
                  <p className="muted">
                    {hasPersonal
                      ? 'You already own a personal calendar. You can create more group calendars.'
                      : 'One personal calendar per account. Group calendars can be shared when membership management is available.'}
                  </p>
                </>
              )}
              <label htmlFor="calendar-color">Calendar color</label>
              <div className="color-input">
                <span
                  className="color-dot large"
                  aria-hidden="true"
                  style={{
                    backgroundColor: /^#[0-9a-fA-F]{6}$/.test(color)
                      ? color
                      : 'transparent',
                  }}
                />
                <input
                  id="calendar-color"
                  value={color}
                  onChange={(event) => setColor(event.target.value)}
                  required
                  pattern="#[0-9a-fA-F]{6}"
                  maxLength={7}
                />
              </div>
              <div
                className="color-swatches"
                role="group"
                aria-label="Suggested colors"
              >
                {SWATCHES.map(([swatch, label]) => (
                  <button
                    type="button"
                    key={swatch}
                    className="color-swatch"
                    style={{ backgroundColor: swatch }}
                    aria-label={label}
                    title={label}
                    aria-pressed={color.toLowerCase() === swatch.toLowerCase()}
                    onClick={() => setColor(swatch)}
                  />
                ))}
              </div>
            </fieldset>
            <div className="actions dialog-actions">
              <button type="button" disabled={busy} onClick={closeCalendarForm}>
                Cancel
              </button>
              <button
                className="primary"
                type="submit"
                disabled={busy || expired || unavailable}
              >
                {busy ? 'Saving…' : 'Save calendar'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {activeModal === 'calendar-delete' && selected && (
        <Modal
          label="Calendar deletion"
          onDismiss={busy ? undefined : keepCalendar}
        >
          {errorBanner}
          <section
            className="delete-confirm"
            aria-label="Confirm calendar deletion"
          >
            <h4>Delete {selected.name}?</h4>
            <p>
              This calendar will be removed from your workspace and will no
              longer be available to its members.
            </p>
            <div className="actions dialog-actions">
              <button disabled={busy} onClick={keepCalendar}>
                Keep calendar
              </button>
              <button
                className="danger"
                disabled={busy || expired || unavailable}
                onClick={remove}
              >
                {busy ? 'Deleting…' : 'Confirm delete'}
              </button>
            </div>
          </section>
        </Modal>
      )}

      {activeModal === 'event-delete' && eventToDelete && (
        <Modal
          label="Event deletion"
          onDismiss={busy ? undefined : () => setEventToDelete(null)}
        >
          {errorBanner}
          <section
            className="delete-confirm"
            aria-label="Delete event confirmation"
          >
            <h4>Delete event?</h4>
            <p>Delete “{eventToDelete.title}” from this calendar?</p>
            <div className="actions dialog-actions">
              <button disabled={busy} onClick={() => setEventToDelete(null)}>
                Keep event
              </button>
              <button
                className="danger"
                disabled={busy || expired || unavailable}
                onClick={removeEvent}
              >
                {busy ? 'Deleting event…' : 'Confirm delete event'}
              </button>
            </div>
          </section>
        </Modal>
      )}

      {activeModal === 'event-editor' && selected && (
        <Modal label="Event editor" size="large">
          {errorBanner}
          <EventEditor
            key={`event-editor-${selected.id}-${editingEventId ?? 'new'}`}
            calendar={selected}
            accessToken={accessToken}
            eventId={editingEventId}
            initialSlot={slotDraft ?? undefined}
            onCancel={closeEventEditor}
            onCreated={() => {
              closeEventEditor()
              setEventRevision((value) => value + 1)
              setNotice(editingEventId ? 'Event updated.' : 'Event created.')
            }}
            onSessionExpired={handleSessionExpired}
            onRefreshCalendars={refresh}
          />
        </Modal>
      )}

      {notice && (
        <p role="status" className="snackbar">
          {notice}
        </p>
      )}
    </section>
  )
}

const SWATCHES: [string, string][] = [
  ['#D50000', 'Red'],
  ['#E67C73', 'Coral'],
  ['#F4511E', 'Orange'],
  ['#F6BF26', 'Yellow'],
  ['#33B679', 'Green'],
  ['#0B8043', 'Forest'],
  ['#039BE5', 'Sky'],
  ['#3F51B5', 'Indigo'],
  ['#7986CB', 'Lavender'],
  ['#8E24AA', 'Purple'],
  ['#616161', 'Graphite'],
  ['#4285F4', 'Blue'],
]
