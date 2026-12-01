import type { createApiClient } from './client'

export interface ExportRange {
  start: string
  end: string
}

export async function exportCalendar(
  client: ReturnType<typeof createApiClient>,
  accessToken: string,
  calendarId: string,
  range: ExportRange,
  signal?: AbortSignal,
): Promise<Blob> {
  if (!accessToken.trim()) throw new Error('An access token is required')
  if (
    !calendarId ||
    calendarId === '.' ||
    calendarId === '..' ||
    /[\\/\s]/.test(calendarId)
  )
    throw new Error('A calendar ID must be a nonempty path segment')
  const start = Date.parse(range.start),
    end = Date.parse(range.end)
  if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end)
    throw new Error('A valid positive export range is required')
  const query = new URLSearchParams({ start: range.start, end: range.end })
  const text = await client.requestText(
    `calendars/${encodeURIComponent(calendarId)}/calendar.ics?${query}`,
    'text/calendar',
    {
      accessToken,
      signal,
      cache: 'no-store',
      redirect: 'error',
    },
  )
  // Reject obvious proxy/login responses even when a host gives them the wrong MIME type.
  if (
    !text.trim().startsWith('BEGIN:VCALENDAR') ||
    !text.trim().endsWith('END:VCALENDAR')
  )
    throw new Error('The server did not return a calendar file')
  return new Blob([text], { type: 'text/calendar;charset=utf-8' })
}

/** Keep bearer tokens out of navigations, filenames, and persistent storage. */
export function saveCalendarFile(file: Blob, range: ExportRange) {
  const url = URL.createObjectURL(file)
  const revoke = URL.revokeObjectURL.bind(URL)
  const link = document.createElement('a')
  try {
    link.href = url
    link.download = `calfinity-${range.start.slice(0, 10)}-to-${range.end.slice(0, 10)}.ics`
    document.body.append(link)
    link.click()
  } finally {
    link.remove()
    // Allow the browser to start reading the download before releasing its object URL.
    setTimeout(() => revoke(url), 1000)
  }
}
