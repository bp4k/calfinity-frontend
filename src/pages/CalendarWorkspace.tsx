import CalendarSubscriptions from '../components/CalendarSubscriptions'
import CalendarDisplay from '../calendar/CalendarWorkspace'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SharingPanel from '../components/SharingPanel'
import EventEditor from '../components/EventEditor'
import InvitationInbox from '../components/InvitationInbox'
import CalDavSettings from '../components/CalDavSettings'
import type { FormEvent } from 'react'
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

export default function CalendarWorkspace({
  accessToken,
  onLogin,
}: {
  accessToken: string
  onLogin: () => void
}) {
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

  return (
    <section
      className="workspace"
      aria-label="Calendar workspace"
      aria-busy={loading || busy}
    >
      <header className="workspace-header">
        <div>
          <p className="eyebrow">YOUR WORKSPACE</p>
          <h2>Calendars</h2>
          <p>Make room for what matters.</p>
        </div>
        <div className="actions">
          <button
            disabled={loading || busy || expired || eventEditorOpen}
            onClick={refresh}
          >
            Refresh calendars
          </button>
          <button
            className="primary"
            disabled={
              loading || busy || !!loadError || expired || eventEditorOpen
            }
            onClick={() => openEditor('create')}
          >
            New calendar
          </button>
        </div>
      </header>
      <CalDavSettings
        accessToken={accessToken}
        disabled={expired}
        onSessionExpired={handleSessionExpired}
      />
      <InvitationInbox
        accessToken={accessToken}
        disabled={loading || busy || expired || !!editor || eventEditorOpen}
        onAccepted={refresh}
        onSessionExpired={handleSessionExpired}
        onBusyChange={setBusy}
      />
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      {(loadError || actionError) && (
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
      )}
      {loading ? (
        <p role="status">Loading calendars…</p>
      ) : (
        !loadError && (
          <div className="workspace-grid">
            <aside className="calendar-list" aria-label="Your calendars">
              {(['OWNER', 'SHARED'] as const).map((group) => (
                <div key={group}>
                  <h3>
                    {group === 'OWNER' ? 'My calendars' : 'Shared with me'}
                  </h3>
                  {calendars
                    .filter(
                      (calendar) =>
                        (calendar.currentUserRole === 'OWNER') ===
                        (group === 'OWNER'),
                    )
                    .map((calendar) => (
                      <button
                        key={calendar.id}
                        className="calendar-item"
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
                        <span
                          className="color-dot"
                          style={{ backgroundColor: calendar.color }}
                        />
                        <span>
                          {calendar.name}
                          <small>
                            {calendar.type === 'PERSONAL'
                              ? 'Personal'
                              : 'Group'}{' '}
                            · {calendar.currentUserRole.toLowerCase()}
                          </small>
                        </span>
                      </button>
                    ))}
                  {!calendars.some(
                    (calendar) =>
                      (calendar.currentUserRole === 'OWNER') ===
                      (group === 'OWNER'),
                  ) && (
                    <p className="muted">
                      {group === 'OWNER'
                        ? 'No calendars yet.'
                        : 'No shared calendars yet.'}
                    </p>
                  )}
                </div>
              ))}
            </aside>
            <div className="calendar-detail">
              {editor ? (
                <form
                  onSubmit={save}
                  aria-label={
                    editor === 'create' ? 'Create calendar' : 'Edit calendar'
                  }
                >
                  <h3 ref={formHeading} tabIndex={-1}>
                    {editor === 'create'
                      ? 'Create a calendar'
                      : 'Edit calendar'}
                  </h3>
                  <p>Choose a name and color to make it yours.</p>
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
                      <input
                        id="calendar-color"
                        value={color}
                        onChange={(event) => setColor(event.target.value)}
                        required
                        pattern="#[0-9a-fA-F]{6}"
                        maxLength={7}
                      />
                      <span
                        className="color-dot"
                        style={{
                          backgroundColor: /^#[0-9a-fA-F]{6}$/.test(color)
                            ? color
                            : 'transparent',
                        }}
                      />
                    </div>
                  </fieldset>
                  <div className="actions">
                    <button
                      className="primary"
                      type="submit"
                      disabled={busy || expired || unavailable}
                    >
                      {busy ? 'Saving…' : 'Save calendar'}
                    </button>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => {
                        setEditor(null)
                        setActionError((previous) =>
                          previous?.status === 401 ? previous : null,
                        )
                      }}
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              ) : selected ? (
                <>
                  <p className="eyebrow">
                    {selected.type === 'PERSONAL'
                      ? 'PERSONAL CALENDAR'
                      : 'GROUP CALENDAR'}
                  </p>
                  <h3 className="selected-title">
                    <span
                      className="color-dot"
                      style={{ backgroundColor: selected.color }}
                    />
                    {selected.name}
                  </h3>
                  <p>
                    Your role:{' '}
                    <strong>{selected.currentUserRole.toLowerCase()}</strong>
                  </p>
                  {eventEditorOpen ? (
                    <EventEditor
                      key={`event-editor-${selected.id}-${editingEventId ?? 'new'}`}
                      calendar={selected}
                      accessToken={accessToken}
                      eventId={editingEventId}
                      onCancel={() => setEventEditorOpen(false)}
                      onCreated={() => {
                        setEventEditorOpen(false)
                        setEventRevision((value) => value + 1)
                        setNotice(
                          editingEventId ? 'Event updated.' : 'Event created.',
                        )
                      }}
                      onSessionExpired={handleSessionExpired}
                      onRefreshCalendars={refresh}
                    />
                  ) : (
                    selected.currentUserRole !== 'VIEWER' && (
                      <div className="actions event-actions">
                        <button
                          className="primary"
                          disabled={busy || expired || unavailable}
                          onClick={() => {
                            setEventToDelete(null)
                            setEditingEventId(undefined)
                            setEventEditorOpen(true)
                            setSharingOpen(false)
                            setConfirmDelete(false)
                            setNotice('')
                          }}
                        >
                          New event
                        </button>
                      </div>
                    )
                  )}
                  {!expired && !unavailable && (
                    <CalendarDisplay
                      key={selected.id}
                      accessToken={accessToken}
                      calendarId={selected.id}
                      color={selected.color}
                      refreshKey={eventRevision}
                      onLogin={onLogin}
                      onEdit={
                        selected.currentUserRole !== 'VIEWER' &&
                        !eventEditorOpen &&
                        !busy
                          ? (eventId) => {
                              setEventToDelete(null)
                              setEditingEventId(eventId)
                              setEventEditorOpen(true)
                              setSharingOpen(false)
                              setConfirmDelete(false)
                              setNotice('')
                            }
                          : undefined
                      }
                      onDelete={
                        selected.currentUserRole !== 'VIEWER' &&
                        !eventEditorOpen &&
                        !busy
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
                  )}
                  {eventToDelete?.calendarId === selected.id && (
                    <section
                      className="delete-confirm"
                      aria-label="Delete event confirmation"
                    >
                      <p>Delete “{eventToDelete.title}” from this calendar?</p>
                      <div className="actions">
                        <button
                          className="danger"
                          disabled={busy || expired || unavailable}
                          onClick={removeEvent}
                        >
                          {busy ? 'Deleting event…' : 'Confirm delete event'}
                        </button>
                        <button
                          disabled={busy}
                          onClick={() => setEventToDelete(null)}
                        >
                          Keep event
                        </button>
                      </div>
                    </section>
                  )}
                  {selected.currentUserRole !== 'VIEWER' &&
                    !expired &&
                    !unavailable &&
                    !eventEditorOpen && (
                      <div className="sharing-controls">
                        <button
                          aria-expanded={sharingOpen}
                          onClick={() => setSharingOpen((value) => !value)}
                        >
                          {sharingOpen
                            ? 'Close sharing'
                            : selected.currentUserRole === 'OWNER'
                              ? 'Manage sharing'
                              : 'View members'}
                        </button>
                        {sharingOpen && (
                          <SharingPanel
                            key={selected.id}
                            accessToken={accessToken}
                            calendarId={selected.id}
                            role={selected.currentUserRole}
                            onSessionExpired={handleSessionExpired}
                            onRefreshCalendars={refresh}
                          />
                        )}
                      </div>
                    )}
                  {selected.currentUserRole === 'OWNER' &&
                    !expired &&
                    !unavailable && (
                      <CalendarSubscriptions
                        key={`subscriptions-${selected.id}`}
                        accessToken={accessToken}
                        calendarId={selected.id}
                      />
                    )}
                  {selected.currentUserRole === 'OWNER' ? (
                    confirmDelete ? (
                      <section
                        className="delete-confirm"
                        aria-label="Confirm calendar deletion"
                      >
                        <h4>Delete {selected.name}?</h4>
                        <p>
                          This calendar will be removed from your workspace and
                          will no longer be available to its members.
                        </p>
                        <div className="actions">
                          <button
                            className="danger"
                            disabled={busy || expired || unavailable}
                            onClick={remove}
                          >
                            {busy ? 'Deleting…' : 'Confirm delete'}
                          </button>
                          <button
                            disabled={busy}
                            onClick={() => {
                              setConfirmDelete(false)
                              setActionError((previous) =>
                                previous?.status === 401 ? previous : null,
                              )
                            }}
                          >
                            Keep calendar
                          </button>
                        </div>
                      </section>
                    ) : (
                      <div className="actions">
                        <button
                          disabled={
                            busy || expired || unavailable || eventEditorOpen
                          }
                          onClick={() => openEditor('edit')}
                        >
                          Edit calendar
                        </button>
                        <button
                          className="danger"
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
                          Delete calendar
                        </button>
                      </div>
                    )
                  ) : (
                    <p className="muted">
                      Calendar settings are managed by its owner.
                    </p>
                  )}
                </>
              ) : (
                <div className="empty-state">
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
              )}
            </div>
          </div>
        )
      )}
    </section>
  )
}
