// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CalendarExport from './CalendarExport'
import { saveCalendarFile } from '../lib/api/calendar-export'
const range = { start: '2026-11-01T00:00:00Z', end: '2026-12-01T00:00:00Z' }
const ics = 'BEGIN:VCALENDAR\r\nVERSION:2.0\r\nEND:VCALENDAR\r\n'
const fetcher = vi.fn(),
  createUrl = vi.fn(() => 'blob:calendar-export'),
  revokeUrl = vi.fn(),
  onLogin = vi.fn()
function calendar() {
  return new Response(ics, { headers: { 'Content-Type': 'text/calendar' } })
}
function mount(disabled = false) {
  return render(
    <CalendarExport
      accessToken="secret"
      calendarId="cal"
      range={range}
      disabled={disabled}
      onLogin={onLogin}
    />,
  )
}
beforeEach(() => {
  vi.stubGlobal('fetch', fetcher)
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = createUrl
      static revokeObjectURL = revokeUrl
    },
  )
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {})
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})
it('downloads only after a click and gives a one-time export explanation', async () => {
  fetcher.mockResolvedValue(calendar())
  mount()
  expect(fetcher).not.toHaveBeenCalled()
  expect(screen.getByText(/Future changes will not sync/)).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  await screen.findByText(/Download requested/)
  expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledOnce()
  expect(createUrl).toHaveBeenCalledWith(expect.any(Blob))
  expect(document.querySelector('a[download]')).toBeNull()
})
it('uses a credential-free filename and releases the temporary URL after starting the download', () => {
  vi.useFakeTimers()
  let download = '',
    href = ''
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    download = this.download
    href = this.href
  })
  saveCalendarFile(new Blob([ics]), range)
  expect(download).toBe('calfinity-2026-11-01-to-2026-12-01.ics')
  expect(href).toBe('blob:calendar-export')
  expect(revokeUrl).not.toHaveBeenCalled()
  vi.runAllTimers()
  expect(revokeUrl).toHaveBeenCalledWith('blob:calendar-export')
})
it('prevents duplicate exports, aborts on unmount, and ignores late files', async () => {
  let finish!: (value: Response) => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  const view = mount()
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  fireEvent.click(screen.getByRole('button', { name: 'Preparing export…' }))
  expect(fetcher).toHaveBeenCalledOnce()
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => finish(calendar()))
  expect(createUrl).not.toHaveBeenCalled()
})
it('does not export while the calendar is loading or unavailable', () => {
  mount(true)
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  expect(fetcher).not.toHaveBeenCalled()
})
it('handles network failure and a manual retry without downloading the failure', async () => {
  fetcher
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(calendar())
  mount()
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  await screen.findByRole('alert')
  expect(createUrl).not.toHaveBeenCalled()
  fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
  await screen.findByText(/Download requested/)
  expect(fetcher).toHaveBeenCalledTimes(2)
})
it.each([401, 403, 404])(
  'blocks further export after HTTP %s',
  async (status) => {
    fetcher.mockResolvedValue(
      new Response('{}', {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
    await screen.findByRole('alert')
    expect(
      (screen.getByRole('button', { name: 'Export .ics' }) as HTMLButtonElement)
        .disabled,
    ).toBe(true)
    expect(createUrl).not.toHaveBeenCalled()
    if (status === 401) {
      fireEvent.click(screen.getByRole('button', { name: 'Sign in to export' }))
      expect(onLogin).toHaveBeenCalledOnce()
    }
  },
)
it.each([400, 422, 503])(
  'shows actionable export HTTP %s errors without creating a file',
  async (status) => {
    fetcher.mockResolvedValue(
      new Response('{}', {
        status,
        headers: { 'Content-Type': 'application/json' },
      }),
    )
    mount()
    fireEvent.click(screen.getByRole('button', { name: 'Export .ics' }))
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(
      status === 400
        ? 'range was rejected'
        : status === 422
          ? 'unsupported or invalid'
          : 'temporarily unavailable',
    )
    expect(createUrl).not.toHaveBeenCalled()
  },
)
