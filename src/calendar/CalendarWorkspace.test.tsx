// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CalendarDisplay from './CalendarWorkspace'

const fetcher = vi.fn()
const onLogin = vi.fn()
const event = {
  eventId: 'event',
  calendarId: 'calendar',
  title: 'Team retreat',
  allDay: true,
  gregorianStart: '2026-11-10T00:00:00Z',
  gregorianEnd: '2026-11-13T00:00:00Z',
}
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount() {
  return render(
    <CalendarDisplay
      accessToken="token"
      calendarId="calendar"
      color="#225e50"
      onLogin={onLogin}
    />,
  )
}
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-11-15T12:00:00Z'))
  vi.stubGlobal('fetch', fetcher)
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})

it('shows the inclusive final day for a multi-day all-day event', async () => {
  fetcher.mockResolvedValue(json([event]))
  mount()
  fireEvent.click((await screen.findAllByText('Team retreat'))[0])
  expect(screen.getByLabelText('Event details').textContent).toContain(
    'Nov 10, 2026 – Nov 12, 2026',
  )
})

it('offers sign-in when the occurrence request expires', async () => {
  fetcher.mockResolvedValue(json({ code: 'INVALID_TOKEN' }, 401))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Sign in again' }))
  expect(onLogin).toHaveBeenCalledOnce()
  expect(fetcher).toHaveBeenCalledTimes(1)
})

it('retries a failed request and displays the empty range result', async () => {
  fetcher.mockResolvedValueOnce(json({}, 503)).mockResolvedValueOnce(json([]))
  mount()
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }))
  await screen.findByText('No events in this range.')
})

it('ignores an obsolete response after navigating to another month', async () => {
  let resolveOld!: (response: Response) => void
  fetcher
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          resolveOld = resolve
        }),
    )
    .mockResolvedValueOnce(json([]))
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Next' }))
  await screen.findByText('No events in this range.')
  await act(async () => resolveOld(json([event])))
  expect(screen.queryByText('Team retreat')).toBeNull()
  const firstOptions = fetcher.mock.calls[0][1]
  expect(firstOptions.signal.aborted).toBe(true)
})

it('exports exactly the loaded occurrence range, including an empty calendar', async () => {
  const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n'
  fetcher
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(
      new Response(ics, { headers: { 'Content-Type': 'text/calendar' } }),
    )
  const createUrl = vi.fn().mockReturnValue('blob:export')
  const originalCreate = URL.createObjectURL,
    originalRevoke = URL.revokeObjectURL
  URL.createObjectURL = createUrl
  URL.revokeObjectURL = vi.fn()
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  try {
    mount()
    await screen.findByText('No events in this range.')
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
    await screen.findByText(/Download requested/)
    const occurrenceUrl = new URL(fetcher.mock.calls[0][0], 'http://localhost')
    const exportUrl = new URL(fetcher.mock.calls[1][0], 'http://localhost')
    expect(exportUrl.pathname).toBe('/api/v1/calendars/calendar/calendar.ics')
    expect(exportUrl.search).toBe(occurrenceUrl.search)
    expect(fetcher.mock.calls[1][1].headers.get('Authorization')).toBe(
      'Bearer token',
    )
    expect(click).toHaveBeenCalledOnce()
  } finally {
    URL.createObjectURL = originalCreate
    URL.revokeObjectURL = originalRevoke
    click.mockRestore()
  }
})

it('cancels export on range navigation and never downloads an obsolete file', async () => {
  let finishExport!: (response: Response) => void
  fetcher
    .mockResolvedValueOnce(json([]))
    .mockImplementationOnce(
      () =>
        new Promise<Response>((resolve) => {
          finishExport = resolve
        }),
    )
    .mockResolvedValueOnce(json([]))
  const click = vi
    .spyOn(HTMLAnchorElement.prototype, 'click')
    .mockImplementation(() => {})
  try {
    mount()
    await screen.findByText('No events in this range.')
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
    const signal = fetcher.mock.calls[1][1].signal as AbortSignal
    fireEvent.click(screen.getByRole('button', { name: 'Next' }))
    expect(signal.aborted).toBe(true)
    await screen.findByText('No events in this range.')
    await act(async () =>
      finishExport(
        new Response('BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n', {
          headers: { 'Content-Type': 'text/calendar' },
        }),
      ),
    )
    expect(click).not.toHaveBeenCalled()
    expect(screen.queryByText(/Download requested/)).toBeNull()
    expect(
      (screen.getByRole('button', { name: 'Export .ics' }) as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  } finally {
    click.mockRestore()
  }
})

it('passes export session expiry through the existing calendar sign-in callback', async () => {
  fetcher.mockResolvedValueOnce(json([])).mockResolvedValueOnce(json({}, 401))
  mount()
  await screen.findByText('No events in this range.')
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  fireEvent.click(
    await screen.findByRole('button', { name: 'Sign in to export' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  expect(fetcher).toHaveBeenCalledTimes(2)
})
