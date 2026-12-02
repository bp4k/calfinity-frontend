// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import CalendarSubscriptions from './CalendarSubscriptions'

function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('creates a copyable feed link and hides it after revocation', async () => {
  const fetcher = vi
    .fn()
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(
      json(
        {
          id: 'subscription-id',
          createdAt: '2026-12-01T12:00:00Z',
          feedPath: 'calendar-feeds/example.ics',
        },
        201,
      ),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  vi.stubGlobal('fetch', fetcher)
  render(<CalendarSubscriptions calendarId="calendar" accessToken="token" />)
  fireEvent.click(
    screen.getByRole('button', { name: 'Manage subscription links' }),
  )
  fireEvent.click(
    await screen.findByRole('button', { name: 'Create subscription link' }),
  )
  const link = await screen.findByRole<HTMLInputElement>('textbox')
  expect(new URL(link.value).pathname).toBe(
    '/api/v1/calendar-feeds/example.ics',
  )
  expect(link.value).not.toContain('token')
  fireEvent.click(screen.getByRole('button', { name: 'Revoke link' }))
  await screen.findByRole('button', { name: 'Create subscription link' })
  await vi.waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  expect(fetcher.mock.calls[2][0]).toBe(
    '/api/v1/calendars/calendar/subscriptions/subscription-id',
  )
})
