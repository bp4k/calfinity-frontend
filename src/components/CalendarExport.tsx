import { useEffect, useRef, useState } from 'react'
import { api, ApiError } from '../lib/api'
import { exportCalendar, saveCalendarFile } from '../lib/api/calendar-export'
import type { ExportRange } from '../lib/api/calendar-export'

function describe(error: unknown) {
  if (error instanceof ApiError) {
    if (error.status === 400)
      return 'The export range was rejected. Choose another calendar view and try again.'
    if (error.status === 401)
      return 'Your session has expired. Sign in again to export.'
    if (error.status === 403)
      return 'You no longer have access to export this calendar. Refresh your calendars.'
    if (error.status === 404)
      return 'This calendar is no longer available. Refresh your calendars.'
    if (error.status === 422)
      return 'An event has unsupported or invalid calendar dates. Contact the calendar owner before exporting.'
    if (error.status === 503)
      return 'Calendar export is temporarily unavailable. Please try again later.'
  }
  return 'Could not prepare the calendar file. Check your connection and try exporting again.'
}

/** The parent keys this component by calendar, range, and refresh to cancel obsolete exports. */
export default function CalendarExport({
  accessToken,
  calendarId,
  range,
  disabled,
  onLogin,
}: {
  accessToken: string
  calendarId: string
  range: ExportRange
  disabled: boolean
  onLogin: () => void
}) {
  const pending = useRef<AbortController | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [blocked, setBlocked] = useState(false)
  const [expired, setExpired] = useState(false)
  const [downloaded, setDownloaded] = useState(false)
  useEffect(() => () => pending.current?.abort(), [])

  async function download() {
    if (pending.current || disabled || blocked) return
    const controller = new AbortController()
    pending.current = controller
    setBusy(true)
    setError('')
    setDownloaded(false)
    try {
      const file = await exportCalendar(
        api,
        accessToken,
        calendarId,
        range,
        controller.signal,
      )
      if (controller.signal.aborted) return
      saveCalendarFile(file, range)
      setDownloaded(true)
    } catch (reason) {
      if (controller.signal.aborted) return
      setError(describe(reason))
      if (reason instanceof ApiError) {
        setExpired(reason.status === 401)
        setBlocked([401, 403, 404].includes(reason.status))
      }
    } finally {
      if (!controller.signal.aborted) {
        pending.current = null
        setBusy(false)
      }
    }
  }
  return (
    <section className="calendar-export" aria-label="Export calendar">
      <div className="export-header">
        <div>
          <h4>Take your calendar with you</h4>
          <p>
            Download a one-time .ics file for the loaded range. Future changes
            will not sync automatically.
          </p>
        </div>
        <button
          onClick={() => void download()}
          disabled={disabled || busy || blocked}
        >
          {busy ? 'Preparing export…' : 'Export .ics'}
        </button>
      </div>
      <details>
        <summary>What’s included?</summary>
        <p>
          All events overlapping the loaded range, including adjacent days in
          month view. Import the file into another calendar app.
        </p>
        <p>
          From {new Date(range.start).toLocaleString()} to{' '}
          {new Date(range.end).toLocaleString()} (end exclusive). Times use your
          browser’s time zone.
        </p>
      </details>
      {busy && <p role="status">Preparing your calendar file…</p>}
      {downloaded && (
        <p role="status">
          Download requested. You can import the .ics file into your calendar
          app.
        </p>
      )}
      {error && (
        <div role="alert" className="error">
          <p>{error}</p>
          {expired && <button onClick={onLogin}>Sign in to export</button>}
        </div>
      )}
    </section>
  )
}
