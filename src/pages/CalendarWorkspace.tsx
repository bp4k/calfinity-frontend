import CalendarSubscriptions from '../components/CalendarSubscriptions'
import CalendarDisplay from '../calendar/CalendarWorkspace'
import type {
  DisplayCalendar,
  SlotSelection,
} from '../calendar/CalendarWorkspace'
import MiniMonth from '../calendar/MiniMonth'
import { visibleRange } from '../calendar/dates'
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import {
  Body1,
  Button,
  Caption1,
  Caption1Strong,
  Checkbox,
  ColorSwatch,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogTitle,
  Divider,
  Field,
  Input,
  Spinner,
  Subtitle2,
  SwatchPicker,
  Title3,
  Toast,
  ToastTitle,
  Toaster,
  useToastController,
} from '@fluentui/react-components'
import { ChoiceDropdown, DangerButton, ErrorBar } from '../components/ui'
import SharingPanel from '../components/SharingPanel'
import EventEditor from '../components/EventEditor'
import InvitationInbox from '../components/InvitationInbox'
import LeaveCalendar from '../components/LeaveCalendar'
import CalDavSettings from '../components/CalDavSettings'
import CalendarExport from '../components/CalendarExport'
import Icon from '../components/Icons'
import Menu from '../components/Menu'
import type { MenuItem } from '../components/Menu'
import Modal from '../components/Modal'
import { addHours, isToday, startOfHour } from 'date-fns'
import type { CSSProperties, FormEvent } from 'react'
import type { View } from 'react-big-calendar'
import { api, ApiError, createEventApi } from '../lib/api'
import { createCalendarApi } from '../lib/api/calendars'
import type { Calendar, CalendarType } from '../lib/api/calendars'
import { readStored, writeStored } from '../lib/local-settings'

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

/** Calendars the person has switched off in the sidebar, remembered in this browser. */
const HIDDEN_KEY = 'calfinity.hidden-calendars'
function loadHidden() {
  const stored = readStored<unknown>(HIDDEN_KEY)
  return Array.isArray(stored)
    ? stored.filter((id): id is string => typeof id === 'string')
    : []
}

type Panel = 'sharing' | 'leave' | 'export' | 'subscriptions'
const canWrite = (calendar: Calendar) => calendar.currentUserRole !== 'VIEWER'

export default function CalendarWorkspace({
  accessToken,
  onLogin,
  sidebarOpen = true,
  onSidebarClose,
  calDavOpen = false,
  onCalDavClose,
}: {
  accessToken: string
  onLogin: () => void
  sidebarOpen?: boolean
  onSidebarClose?: () => void
  /** Shows the "Connect a calendar app" dialog (opened from the profile menu). */
  calDavOpen?: boolean
  onCalDavClose?: () => void
}) {
  const [focusDate, setFocusDate] = useState(() => new Date())
  const [calendarView, setCalendarView] = useState<View>('week')
  const [slotDraft, setSlotDraft] = useState<SlotSelection | null>(null)
  const calendarsApi = useMemo(
    () => createCalendarApi(api, accessToken),
    [accessToken],
  )
  const [calendars, setCalendars] = useState<Calendar[]>([])
  const [hiddenIds, setHiddenIds] = useState<string[]>(loadHidden)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<Failure | null>(null)
  const [actionError, setActionError] = useState<Failure | null>(null)
  const [reload, setReload] = useState(0)
  // The calendar acted on from its sidebar menu (edit, delete, sharing, …).
  const [targetId, setTargetId] = useState<string | null>(null)
  const [panel, setPanel] = useState<Panel | null>(null)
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
  const toasterId = useId()
  const { dispatchToast } = useToastController(toasterId)
  const [sessionExpired, setSessionExpired] = useState(false)
  const [eventEditorOpen, setEventEditorOpen] = useState(false)
  const [editingEventId, setEditingEventId] = useState<string | undefined>()
  // The calendar the open event editor saves to.
  const [eventCalendarId, setEventCalendarId] = useState<string | null>(null)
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
  const target = calendars.find((calendar) => calendar.id === targetId)
  const eventCalendar = calendars.find(
    (calendar) => calendar.id === eventCalendarId,
  )
  const visibleCalendars = calendars.filter(
    (calendar) => !hiddenIds.includes(calendar.id),
  )
  const writableCalendars = calendars.filter(canWrite)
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

  useEffect(() => writeStored(HIDDEN_KEY, hiddenIds), [hiddenIds])
  useEffect(() => () => mutation.current?.abort(), [])
  useEffect(() => {
    if (editor) formHeading.current?.focus()
  }, [editor])
  /** Shows a short confirmation as a Fluent toast. */
  function notify(message: string) {
    dispatchToast(
      <Toast>
        <ToastTitle>{message}</ToastTitle>
      </Toast>,
      { intent: 'success', timeout: 6000, position: 'bottom' },
    )
  }

  /** Where a new event goes: the last calendar picked, else a visible personal one. */
  function defaultEventCalendar() {
    const preferred = writableCalendars.find(
      (calendar) => calendar.id === eventCalendarId,
    )
    const visible = writableCalendars.filter(
      (calendar) => !hiddenIds.includes(calendar.id),
    )
    return (
      preferred ??
      visible.find(
        (calendar) =>
          calendar.type === 'PERSONAL' && calendar.currentUserRole === 'OWNER',
      ) ??
      visible[0] ??
      writableCalendars[0]
    )
  }
  const draftCalendar = eventCalendar ?? defaultEventCalendar()

  function clearTransient() {
    setEventToDelete(null)
    setConfirmDelete(false)
    setPanel(null)
  }
  function openEventEditor(
    calendarId: string,
    eventId?: string,
    slot?: SlotSelection,
  ) {
    clearTransient()
    setEventCalendarId(calendarId)
    setEditingEventId(eventId)
    setSlotDraft(eventId ? null : (slot ?? null))
    setEventEditorOpen(true)
  }
  function openNewEvent(slot: SlotSelection) {
    const calendar = defaultEventCalendar()
    if (calendar) openEventEditor(calendar.id, undefined, slot)
  }
  function closeEventEditor() {
    setEventEditorOpen(false)
    setSlotDraft(null)
  }

  function refresh() {
    clearTransient()
    setEventEditorOpen(false)
    setLoading(true)
    setLoadError(null)
    setActionError(null)
    setEditor(null)
    setReload((value) => value + 1)
  }
  function openEditor(mode: 'create' | 'edit', calendar?: Calendar) {
    clearTransient()
    setTargetId(calendar?.id ?? null)
    setEditor(mode)
    setActionError(null)
    setName(mode === 'edit' && calendar ? calendar.name : '')
    setColor(mode === 'edit' && calendar ? calendar.color : '#4285F4')
    setType(hasPersonal ? 'GROUP' : 'PERSONAL')
  }
  function openPanel(next: Panel | 'delete', calendar: Calendar) {
    clearTransient()
    setTargetId(calendar.id)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
    if (next === 'delete') setConfirmDelete(true)
    else setPanel(next)
  }
  function toggleVisible(calendarId: string) {
    setHiddenIds((previous) =>
      previous.includes(calendarId)
        ? previous.filter((id) => id !== calendarId)
        : [...previous, calendarId],
    )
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
    if (editor === 'edit' && target?.currentUserRole !== 'OWNER') return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setActionError(null)
    try {
      const calendar =
        editor === 'edit' && target
          ? await calendarsApi.update(
              target.id,
              { name: name.trim(), color },
              controller.signal,
            )
          : await calendarsApi.create(
              { name: name.trim(), color, type },
              controller.signal,
            )
      if (controller.signal.aborted) return
      setCalendars((previous) =>
        previous.some((item) => item.id === calendar.id)
          ? previous.map((item) => (item.id === calendar.id ? calendar : item))
          : [...previous, calendar],
      )
      setHiddenIds((previous) => previous.filter((id) => id !== calendar.id))
      notify(editor === 'edit' ? 'Calendar updated.' : 'Calendar created.')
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
      !target ||
      target.currentUserRole !== 'OWNER' ||
      expired ||
      unavailable
    )
      return
    const controller = new AbortController()
    mutation.current = controller
    setBusy(true)
    setActionError(null)
    try {
      await calendarsApi.delete(target.id, controller.signal)
      if (controller.signal.aborted) return
      setCalendars((previous) =>
        previous.filter((calendar) => calendar.id !== target.id),
      )
      setHiddenIds((previous) => previous.filter((id) => id !== target.id))
      setConfirmDelete(false)
      notify('Calendar deleted.')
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
    const calendar = calendars.find(
      (item) => item.id === eventToDelete?.calendarId,
    )
    if (
      mutation.current ||
      !eventToDelete ||
      !calendar ||
      !canWrite(calendar) ||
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
      notify('Event deleted.')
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

  const canCreateEvents = writableCalendars.length > 0
  const eventActionsEnabled = canCreateEvents && !eventEditorOpen && !busy
  const activeModal = eventToDelete
    ? 'event-delete'
    : target && confirmDelete && target.currentUserRole === 'OWNER'
      ? 'calendar-delete'
      : editor
        ? 'calendar-form'
        : eventCalendar && eventEditorOpen
          ? 'event-editor'
          : target && panel
            ? panel
            : calDavOpen
              ? 'caldav'
              : null
  // Show failures where the person is looking: inside an open dialog, otherwise above the calendar.
  const errorBanner = (loadError || actionError) && (
    <ErrorBar
      className="workspace-error"
      actions={
        expired ? (
          <Button onClick={onLogin}>Sign in again</Button>
        ) : loadError ? (
          <Button onClick={refresh}>Retry loading calendars</Button>
        ) : unavailable ? (
          <Button disabled={busy} onClick={refresh}>
            Refresh calendars to continue
          </Button>
        ) : undefined
      }
    >
      {(loadError || actionError)?.message}
    </ErrorBar>
  )
  function closeCalendarForm() {
    setEditor(null)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
  }
  function keepCalendar() {
    setConfirmDelete(false)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
  }
  function closePanel() {
    setPanel(null)
    setActionError((previous) => (previous?.status === 401 ? previous : null))
  }

  function menuItems(calendar: Calendar): MenuItem[] {
    const blocked = busy || expired || unavailable
    const owner = calendar.currentUserRole === 'OWNER'
    const items: MenuItem[] = [
      {
        label: 'Export .ics',
        icon: 'download',
        disabled: blocked,
        onSelect: () => openPanel('export', calendar),
      },
    ]
    if (canWrite(calendar))
      items.push({
        label: owner ? 'Manage sharing' : 'View members',
        icon: 'people',
        disabled: blocked,
        onSelect: () => openPanel('sharing', calendar),
      })
    if (owner)
      items.push(
        {
          label: 'Subscription links',
          icon: 'link',
          disabled: blocked,
          onSelect: () => openPanel('subscriptions', calendar),
        },
        {
          label: 'Edit calendar',
          icon: 'edit',
          disabled: blocked,
          onSelect: () => openEditor('edit', calendar),
        },
        {
          label: 'Delete calendar',
          icon: 'trash',
          danger: true,
          disabled: blocked,
          onSelect: () => openPanel('delete', calendar),
        },
      )
    else
      items.push({
        label: 'Leave calendar',
        icon: 'logout',
        danger: true,
        disabled: blocked || loading,
        onSelect: () => openPanel('leave', calendar),
      })
    return items
  }

  const displayCalendars: DisplayCalendar[] = visibleCalendars.map(
    (calendar) => ({
      id: calendar.id,
      name: calendar.name,
      color: calendar.color,
      editable: canWrite(calendar),
    }),
  )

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
          {canCreateEvents && (
            <Button
              className="create-button"
              size="large"
              icon={<Icon name="add" size={20} />}
              disabled={busy || expired || unavailable || eventEditorOpen}
              title="Create an event"
              onClick={() => openNewEvent(defaultSlot(focusDate))}
            >
              New event
            </Button>
          )}
          <MiniMonth value={focusDate} onChange={setFocusDate} />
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
          <Divider className="sidebar-divider" />
          <div className="sidebar-section-header">
            <Caption1Strong className="sidebar-section-title">
              Calendars
            </Caption1Strong>
            <Button
              appearance="subtle"
              size="small"
              icon={<Icon name="refresh" size={16} />}
              aria-label="Refresh calendars"
              title="Refresh calendars"
              disabled={loading || busy || expired || eventEditorOpen}
              onClick={refresh}
            />
            <Button
              appearance="subtle"
              size="small"
              icon={<Icon name="add" size={16} />}
              aria-label="New calendar"
              title="New calendar"
              disabled={
                loading || busy || !!loadError || expired || eventEditorOpen
              }
              onClick={() => openEditor('create')}
            />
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
                    <Subtitle2 as="h3" className="calendar-group-title">
                      {group === 'OWNER' ? 'My calendars' : 'Shared with me'}
                    </Subtitle2>
                    {members.map((calendar) => {
                      const typeLabel =
                        calendar.type === 'PERSONAL' ? 'Personal' : 'Group'
                      const role = calendar.currentUserRole.toLowerCase()
                      const visible = !hiddenIds.includes(calendar.id)
                      return (
                        <div
                          key={calendar.id}
                          className="calendar-row"
                          style={
                            { '--item-color': calendar.color } as CSSProperties
                          }
                        >
                          <Checkbox
                            className="calendar-item"
                            title={`${visible ? 'Hide' : 'Show'} ${calendar.name} — ${typeLabel}, ${role}`}
                            checked={visible}
                            onChange={() => toggleVisible(calendar.id)}
                            label={
                              <>
                                <span className="calendar-item-name">
                                  {calendar.name}
                                </span>{' '}
                                <span className="sr-only">
                                  {typeLabel} · {role}
                                </span>
                              </>
                            }
                          />
                          <Menu
                            label={`Options for ${calendar.name}`}
                            triggerClassName="calendar-menu-button"
                            trigger={<Icon name="moreVert" size={16} />}
                            disabled={busy || eventEditorOpen}
                            items={menuItems(calendar)}
                          />
                        </div>
                      )
                    })}
                    {!members.length && (
                      <Caption1 as="p" className="muted">
                        {group === 'OWNER'
                          ? 'No calendars yet.'
                          : 'No shared calendars yet.'}
                      </Caption1>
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
          <div role="status" className="workspace-loading">
            <Spinner size="small" label="Loading calendars…" />
          </div>
        ) : (
          !loadError &&
          (calendars.length ? (
            <div className="calendar-pane">
              <div className="calendar-body">
                {!expired && !unavailable ? (
                  <CalendarDisplay
                    accessToken={accessToken}
                    calendars={displayCalendars}
                    refreshKey={eventRevision}
                    onLogin={onLogin}
                    date={focusDate}
                    onDateChange={setFocusDate}
                    view={calendarView}
                    onViewChange={setCalendarView}
                    placeholder={
                      eventEditorOpen && !editingEventId ? slotDraft : null
                    }
                    placeholderColor={draftCalendar?.color}
                    onSelectSlot={
                      eventActionsEnabled ? openNewEvent : undefined
                    }
                    onEdit={
                      eventActionsEnabled
                        ? (eventId, calendarId) =>
                            openEventEditor(calendarId, eventId)
                        : undefined
                    }
                    onDelete={
                      eventActionsEnabled
                        ? (id, title, calendarId) => {
                            clearTransient()
                            setEventToDelete({ id, title, calendarId })
                            setActionError(null)
                          }
                        : undefined
                    }
                  />
                ) : (
                  <div className="calendar-unavailable">
                    <Body1 as="p" className="muted">
                      Your calendars can’t be shown right now.
                    </Body1>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="empty-state">
              <div className="empty-illustration" aria-hidden="true">
                <Icon name="event" size={36} />
              </div>
              <Title3 as="h3">Your plans start here</Title3>
              <Body1 as="p">
                Create your first calendar to organize personal plans or a
                group’s schedule.
              </Body1>
              <Button
                appearance="primary"
                disabled={expired}
                onClick={() => openEditor('create')}
              >
                Create your first calendar
              </Button>
            </div>
          ))
        )}
      </div>

      {activeModal === 'calendar-form' && (
        <Modal label="Calendar settings">
          <form
            className="calendar-form"
            onSubmit={save}
            aria-label={
              editor === 'create' ? 'Create calendar' : 'Edit calendar'
            }
          >
            <DialogBody>
              <DialogTitle ref={formHeading} tabIndex={-1}>
                {editor === 'create' ? 'Create a calendar' : 'Edit calendar'}
              </DialogTitle>
              <DialogContent className="dialog-stack">
                {errorBanner}
                <Caption1 as="p" className="muted">
                  Choose a name and color to make it yours.
                </Caption1>
                <fieldset
                  className="plain-fieldset dialog-stack"
                  disabled={busy || expired || unavailable}
                >
                  <Field label="Calendar name">
                    <Input
                      id="calendar-name"
                      required
                      value={name}
                      onChange={(_, data) => setName(data.value)}
                      maxLength={255}
                      placeholder="e.g. Family plans"
                    />
                  </Field>
                  {editor === 'create' && (
                    <Field
                      label="Calendar type"
                      hint={
                        hasPersonal
                          ? 'You already own a personal calendar. You can create more group calendars.'
                          : 'One personal calendar per account. Group calendars can be shared when membership management is available.'
                      }
                    >
                      <ChoiceDropdown
                        id="calendar-type"
                        value={type}
                        onValueChange={(value) =>
                          setType(value as CalendarType)
                        }
                        options={[
                          {
                            value: 'PERSONAL',
                            label: 'Personal',
                            disabled: hasPersonal,
                          },
                          { value: 'GROUP', label: 'Group' },
                        ]}
                      />
                    </Field>
                  )}
                  <Field label="Calendar color">
                    <Input
                      id="calendar-color"
                      required
                      value={color}
                      onChange={(_, data) => setColor(data.value)}
                      pattern="#[0-9a-fA-F]{6}"
                      maxLength={7}
                      contentBefore={
                        <span
                          className="color-dot"
                          aria-hidden="true"
                          style={{
                            backgroundColor: /^#[0-9a-fA-F]{6}$/.test(color)
                              ? color
                              : 'transparent',
                          }}
                        />
                      }
                    />
                  </Field>
                  <SwatchPicker
                    aria-label="Suggested colors"
                    layout="row"
                    shape="circular"
                    size="small"
                    className="color-swatches"
                    selectedValue={
                      SWATCHES.find(
                        ([swatch]) =>
                          swatch.toLowerCase() === color.toLowerCase(),
                      )?.[0] ?? ''
                    }
                    onSelectionChange={(_, data) =>
                      setColor(data.selectedValue)
                    }
                  >
                    {SWATCHES.map(([swatch, label]) => (
                      <ColorSwatch
                        key={swatch}
                        value={swatch}
                        color={swatch}
                        aria-label={label}
                        title={label}
                      />
                    ))}
                  </SwatchPicker>
                </fieldset>
              </DialogContent>
              <DialogActions>
                <Button
                  type="button"
                  disabled={busy}
                  onClick={closeCalendarForm}
                >
                  Cancel
                </Button>
                <Button
                  appearance="primary"
                  type="submit"
                  disabled={busy || expired || unavailable}
                >
                  {busy ? 'Saving…' : 'Save calendar'}
                </Button>
              </DialogActions>
            </DialogBody>
          </form>
        </Modal>
      )}

      {activeModal === 'calendar-delete' && target && (
        <Modal
          label="Calendar deletion"
          onDismiss={busy ? undefined : keepCalendar}
        >
          <DialogBody aria-label="Confirm calendar deletion">
            <DialogTitle>Delete {target.name}?</DialogTitle>
            <DialogContent className="dialog-stack">
              {errorBanner}
              <Body1 as="p">
                This calendar will be removed from your workspace and will no
                longer be available to its members.
              </Body1>
            </DialogContent>
            <DialogActions>
              <Button disabled={busy} onClick={keepCalendar}>
                Keep calendar
              </Button>
              <DangerButton
                disabled={busy || expired || unavailable}
                onClick={remove}
              >
                {busy ? 'Deleting…' : 'Confirm delete'}
              </DangerButton>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'event-delete' && eventToDelete && (
        <Modal
          label="Event deletion"
          onDismiss={busy ? undefined : () => setEventToDelete(null)}
        >
          <DialogBody aria-label="Delete event confirmation">
            <DialogTitle>Delete event?</DialogTitle>
            <DialogContent className="dialog-stack">
              {errorBanner}
              <Body1 as="p">
                Delete “{eventToDelete.title}” from{' '}
                {calendars.find((item) => item.id === eventToDelete.calendarId)
                  ?.name ?? 'this calendar'}
                ?
              </Body1>
            </DialogContent>
            <DialogActions>
              <Button disabled={busy} onClick={() => setEventToDelete(null)}>
                Keep event
              </Button>
              <DangerButton
                disabled={busy || expired || unavailable}
                onClick={removeEvent}
              >
                {busy ? 'Deleting event…' : 'Confirm delete event'}
              </DangerButton>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'event-editor' && eventCalendar && (
        <Modal label="Event editor" size="large">
          {errorBanner}
          <EventEditor
            key={`event-editor-${editingEventId ?? 'new'}`}
            calendar={eventCalendar}
            calendarOptions={editingEventId ? undefined : writableCalendars}
            onCalendarChange={setEventCalendarId}
            accessToken={accessToken}
            eventId={editingEventId}
            initialSlot={slotDraft ?? undefined}
            onCancel={closeEventEditor}
            onCreated={() => {
              closeEventEditor()
              setHiddenIds((previous) =>
                previous.filter((id) => id !== eventCalendar.id),
              )
              setEventRevision((value) => value + 1)
              notify(editingEventId ? 'Event updated.' : 'Event created.')
            }}
            onSessionExpired={handleSessionExpired}
            onRefreshCalendars={refresh}
          />
        </Modal>
      )}

      {activeModal === 'sharing' && target && (
        <Modal
          label={`Sharing for ${target.name}`}
          size="large"
          onDismiss={closePanel}
        >
          <DialogBody>
            <DialogTitle>
              <CalendarEyebrow name={target.name} color={target.color} />
              Sharing
            </DialogTitle>
            <DialogContent className="dialog-stack">
              {errorBanner}
              {!expired && !unavailable && (
                <SharingPanel
                  key={target.id}
                  accessToken={accessToken}
                  calendarId={target.id}
                  role={target.currentUserRole}
                  onSessionExpired={handleSessionExpired}
                  onRefreshCalendars={refresh}
                />
              )}
            </DialogContent>
            <DialogActions>
              <Button onClick={closePanel}>Done</Button>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'subscriptions' && target && (
        <Modal
          label={`Subscription links for ${target.name}`}
          onDismiss={closePanel}
        >
          <DialogBody>
            <DialogTitle>
              <CalendarEyebrow name={target.name} color={target.color} />
              Subscription links
            </DialogTitle>
            <DialogContent className="dialog-section">
              <CalendarSubscriptions
                key={target.id}
                accessToken={accessToken}
                calendarId={target.id}
                embedded
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={closePanel}>Done</Button>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'export' && target && (
        <Modal label={`Export ${target.name}`} onDismiss={closePanel}>
          <DialogBody>
            <DialogTitle>
              <CalendarEyebrow name={target.name} color={target.color} />
              Export calendar
            </DialogTitle>
            <DialogContent>
              <CalendarExport
                key={`${target.id}:${eventRevision}`}
                accessToken={accessToken}
                calendarId={target.id}
                range={visibleRange(focusDate, calendarView)}
                disabled={expired || unavailable}
                onLogin={onLogin}
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={closePanel}>Done</Button>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'leave' && target && (
        <Modal
          label={`Leave ${target.name}`}
          onDismiss={busy ? undefined : closePanel}
        >
          <DialogBody>
            <DialogTitle>Leave calendar?</DialogTitle>
            <DialogContent className="dialog-stack">
              {errorBanner}
              <LeaveCalendar
                key={target.id}
                accessToken={accessToken}
                calendarId={target.id}
                name={target.name}
                disabled={loading || busy || expired || unavailable}
                onLeft={() => {
                  refresh()
                  notify(`You left ${target.name}.`)
                }}
                onBusyChange={setBusy}
                onSessionExpired={handleSessionExpired}
                startConfirming
                onCancel={closePanel}
              />
            </DialogContent>
          </DialogBody>
        </Modal>
      )}

      {activeModal === 'caldav' && (
        <Modal
          label="Connect a calendar app"
          size="large"
          onDismiss={onCalDavClose}
        >
          <DialogBody>
            <DialogContent className="dialog-section dialog-stack">
              {errorBanner}
              <CalDavSettings
                accessToken={accessToken}
                disabled={expired}
                onSessionExpired={handleSessionExpired}
                embedded
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={onCalDavClose}>Done</Button>
            </DialogActions>
          </DialogBody>
        </Modal>
      )}

      <Toaster toasterId={toasterId} position="bottom" />
    </section>
  )
}

/** The calendar a dialog is about, shown above the dialog's title. */
function CalendarEyebrow({ name, color }: { name: string; color: string }) {
  return (
    <Caption1 className="dialog-eyebrow">
      <span
        className="color-dot"
        style={{ backgroundColor: color }}
        aria-hidden="true"
      />
      {name}
    </Caption1>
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
