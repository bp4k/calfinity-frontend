// @vitest-environment jsdom
import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import CalendarWorkspace from './CalendarWorkspace'
import { selectedOption } from '../test-utils/fluent'
import type { Calendar } from '../lib/api/calendars'
const owner: Calendar = {
  id: 'one',
  name: 'Personal plans',
  color: '#4285F4',
  type: 'PERSONAL',
  currentUserRole: 'OWNER',
}
const shared: Calendar = {
  ...owner,
  id: 'two',
  name: 'Family',
  type: 'GROUP',
  currentUserRole: 'VIEWER',
}
const fetcher = vi.fn()
function json(value: unknown, status = 200) {
  return new Response(JSON.stringify(value), {
    status,
    headers: { 'Content-Type': 'application/json' },
  })
}
function mount() {
  const onLogin = vi.fn()
  const view = render(
    <CalendarWorkspace accessToken="token" onLogin={onLogin} />,
  )
  return { ...view, onLogin }
}
async function openCalendarMenu(calendarName: string) {
  await userEvent.click(
    await screen.findByRole('button', { name: `Options for ${calendarName}` }),
  )
  return screen.getAllByRole('menuitem').map((item) => item.textContent ?? '')
}
async function chooseCalendarAction(calendarName: string, action: string) {
  await openCalendarMenu(calendarName)
  await userEvent.click(screen.getByRole('menuitem', { name: action }))
}
function memoryStorage() {
  const stored = new Map<string, string>()
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
    removeItem: (key: string) => stored.delete(key),
  })
  return stored
}
beforeEach(() =>
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).includes('/occurrences?')
      ? Promise.resolve(json([]))
      : fetcher(input, init),
  ),
)
afterEach(() => {
  cleanup()
  vi.resetAllMocks()
  vi.unstubAllGlobals()
})
it('shows every calendar at once and limits calendar actions by role', async () => {
  const occurrences: string[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).includes('/occurrences?')) return fetcher(input, init)
    occurrences.push(String(input))
    return Promise.resolve(json([]))
  })
  fetcher.mockResolvedValue(
    json([
      owner,
      shared,
      { ...shared, id: 'three', name: 'Study', currentUserRole: 'EDITOR' },
    ]),
  )
  mount()
  expect(screen.getByText('Loading calendars…')).toBeTruthy()
  for (const name of ['Personal plans', 'Family', 'Study'])
    expect(
      (
        (await screen.findByRole('checkbox', {
          name: new RegExp(`^${name}`),
        })) as HTMLInputElement
      ).checked,
    ).toBe(true)
  await waitFor(() => expect(occurrences).toHaveLength(3))
  expect(screen.queryByRole('heading', { name: owner.name })).toBeNull()

  expect(await openCalendarMenu('Personal plans')).toEqual([
    'Export .ics',
    'Manage sharing',
    'Subscription links',
    'Edit calendar',
    'Delete calendar',
  ])
  await userEvent.keyboard('{Escape}')
  expect(await openCalendarMenu('Study')).toEqual([
    'Export .ics',
    'View members',
    'Leave calendar',
  ])
  await userEvent.keyboard('{Escape}')
  expect(await openCalendarMenu('Family')).toEqual([
    'Export .ics',
    'Leave calendar',
  ])
})

it('hides a calendar’s events when it is switched off and remembers the choice', async () => {
  const stored = memoryStorage()
  const occurrences: string[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    if (!String(input).includes('/occurrences?')) return fetcher(input, init)
    occurrences.push(String(input))
    return Promise.resolve(json([]))
  })
  fetcher.mockImplementation(async () => json([owner, shared]))
  mount()
  await waitFor(() => expect(occurrences).toHaveLength(2))
  const family = screen.getByRole('checkbox', {
    name: /^Family/,
  }) as HTMLInputElement
  await userEvent.click(family)
  expect(family.checked).toBe(false)
  expect(JSON.parse(stored.get('calfinity.hidden-calendars')!)).toEqual(['two'])
  await waitFor(() => expect(occurrences).toHaveLength(3))
  expect(occurrences[2]).toContain('/calendars/one/occurrences')
  cleanup()
  mount()
  expect(
    (
      (await screen.findByRole('checkbox', {
        name: /^Family/,
      })) as HTMLInputElement
    ).checked,
  ).toBe(false)
})

it('BB-18 renders a calendar with 100 returned occurrences on five fresh loads', async () => {
  const start = new Date()
  start.setHours(9, 0, 0, 0)
  const occurrences = Array.from({ length: 100 }, (_, index) => ({
    eventId: `event-${index}`,
    calendarId: owner.id,
    title: `Load test event ${index}`,
    allDay: false,
    gregorianStart: new Date(start.getTime() + index * 300_000).toISOString(),
    gregorianEnd: new Date(
      start.getTime() + (index + 1) * 300_000,
    ).toISOString(),
  }))
  vi.stubGlobal('fetch', async (input: RequestInfo | URL) =>
    json(String(input).includes('/occurrences?') ? occurrences : [owner]),
  )

  for (let attempt = 1; attempt <= 5; attempt++) {
    const began = performance.now()
    const view = mount()
    try {
      const calendar = await screen.findByLabelText('Calendar view')
      await waitFor(() =>
        expect(within(calendar).getAllByText(/^Load test event /)).toHaveLength(
          100,
        ),
      )
      expect(
        performance.now() - began,
        `calendar load ${attempt}`,
      ).toBeLessThan(2000)
    } finally {
      view.unmount()
    }
  }
})

it('exports the visible range from the calendar menu and recovers from an expired session', async () => {
  const occurrences: string[] = []
  const exports: string[] = []
  vi.stubGlobal('fetch', (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input)
    if (url.includes('/occurrences?')) {
      occurrences.push(url)
      return Promise.resolve(json([]))
    }
    if (url.includes('.ics')) {
      exports.push(url)
      return Promise.resolve(json({}, 401))
    }
    return fetcher(input, init)
  })
  fetcher.mockResolvedValue(json([owner]))
  const { onLogin } = mount()
  await waitFor(() => expect(occurrences).toHaveLength(1))
  await chooseCalendarAction('Personal plans', 'Export .ics')
  const dialog = screen.getByRole('dialog', { name: 'Export Personal plans' })
  await userEvent.click(
    within(dialog).getByRole('button', { name: 'Export .ics' }),
  )
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sign in to export' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  const occurrenceUrl = new URL(occurrences[0], 'http://localhost')
  const exportUrl = new URL(exports[0], 'http://localhost')
  expect(exportUrl.pathname).toBe('/api/v1/calendars/one/calendar.ics')
  expect(exportUrl.search).toBe(occurrenceUrl.search)
})
it('creates a first calendar and selects the server response', async () => {
  fetcher
    .mockResolvedValueOnce(json([]))
    .mockResolvedValueOnce(json(owner, 201))
  mount()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Create your first calendar' }),
  )
  await userEvent.type(
    screen.getByLabelText('Calendar name'),
    '  Personal plans  ',
  )
  await userEvent.click(screen.getByRole('button', { name: 'Save calendar' }))
  expect(await screen.findByText('Calendar created.')).toBeTruthy()
  expect(
    (
      screen.getByRole('checkbox', {
        name: /^Personal plans/,
      }) as HTMLInputElement
    ).checked,
  ).toBe(true)
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    name: 'Personal plans',
    type: 'PERSONAL',
    color: '#4285F4',
  })
})
it('defaults new calendars to group when a personal calendar exists', async () => {
  fetcher.mockResolvedValue(json([owner]))
  mount()
  await screen.findByRole('checkbox', { name: /^Personal plans/ })
  await userEvent.click(screen.getByRole('button', { name: 'New calendar' }))
  expect(selectedOption('Calendar type')).toBe('Group')
  await userEvent.click(screen.getByLabelText('Calendar type'))
  expect(
    (await screen.findByRole('option', { name: 'Personal' })).getAttribute(
      'aria-disabled',
    ),
  ).toBe('true')
})
it('edits name and color, then deletes only after confirmation', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner, shared]))
    .mockResolvedValueOnce(
      json({ ...owner, name: 'Renamed', color: '#123456' }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  mount()
  await chooseCalendarAction('Personal plans', 'Edit calendar')
  await userEvent.clear(screen.getByLabelText('Calendar name'))
  await userEvent.type(screen.getByLabelText('Calendar name'), 'Renamed')
  await userEvent.clear(screen.getByLabelText('Calendar color'))
  await userEvent.type(screen.getByLabelText('Calendar color'), '#123456')
  await userEvent.click(screen.getByRole('button', { name: 'Save calendar' }))
  await screen.findByText('Calendar updated.')
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    name: 'Renamed',
    color: '#123456',
  })
  await chooseCalendarAction('Renamed', 'Delete calendar')
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Keep calendar' }))
  expect(fetcher).toHaveBeenCalledTimes(2)
  await chooseCalendarAction('Renamed', 'Delete calendar')
  await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
  await screen.findByText('Calendar deleted.')
  expect(screen.getByRole('checkbox', { name: /^Family/ })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Renamed/ })).toBeNull()
})
it('BB-17 reports a failed calendar load and allows retry', async () => {
  fetcher
    .mockRejectedValueOnce(new Error('Offline'))
    .mockResolvedValueOnce(json([]))
  mount()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Retry loading calendars' }),
  )
  expect(await screen.findByText('Your plans start here')).toBeTruthy()
})
it.each([400, 403, 404, 409])(
  'keeps form data and displays actionable HTTP %s errors',
  async (status) => {
    fetcher
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json({}, status))
    mount()
    await userEvent.click(
      await screen.findByRole('button', { name: 'Create your first calendar' }),
    )
    await userEvent.type(screen.getByLabelText('Calendar name'), 'Plans')
    await userEvent.click(screen.getByRole('button', { name: 'Save calendar' }))
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(
      (screen.getByLabelText('Calendar name') as HTMLInputElement).value,
    ).toBe('Plans')
    if (status === 409)
      expect(screen.getByRole('alert').textContent).toContain(
        'personal calendar already exists',
      )
    if (status === 403 || status === 404)
      expect(
        screen.getByRole('button', { name: 'Refresh calendars to continue' }),
      ).toBeTruthy()
  },
)
it('blocks further mutations after a 401 and offers sign-in', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner]))
    .mockResolvedValueOnce(json({}, 401))
  const { onLogin } = mount()
  await chooseCalendarAction('Personal plans', 'Delete calendar')
  await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
  await userEvent.click(
    await screen.findByRole('button', { name: 'Sign in again' }),
  )
  expect(onLogin).toHaveBeenCalledOnce()
  expect(
    (
      screen.getByRole('button', {
        name: 'Confirm delete',
      }) as HTMLButtonElement
    ).disabled,
  ).toBe(true)
  await userEvent.click(screen.getByRole('button', { name: 'Keep calendar' }))
  expect(
    (screen.getByRole('button', { name: 'New calendar' }) as HTMLButtonElement)
      .disabled,
  ).toBe(true)
})
it('prevents whitespace names and duplicate save requests', async () => {
  let finish!: (response: Response) => void
  fetcher.mockResolvedValueOnce(json([])).mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  mount()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Create your first calendar' }),
  )
  await userEvent.type(screen.getByLabelText('Calendar name'), '   ')
  await userEvent.click(screen.getByRole('button', { name: 'Save calendar' }))
  expect(fetcher).toHaveBeenCalledOnce()
  expect(screen.getByRole('alert').textContent).toContain('1–255')
  await userEvent.type(screen.getByLabelText('Calendar name'), 'Plans')
  await userEvent.dblClick(
    screen.getByRole('button', { name: 'Save calendar' }),
  )
  expect(fetcher).toHaveBeenCalledTimes(2)
  await act(async () => finish(json(owner)))
  await screen.findByText('Calendar created.')
})
it('aborts loading on unmount and ignores late results', async () => {
  let finish!: (response: Response) => void
  fetcher.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        finish = resolve
      }),
  )
  const view = mount()
  await waitFor(() => expect(fetcher).toHaveBeenCalledOnce())
  const signal = fetcher.mock.calls[0][1].signal as AbortSignal
  view.unmount()
  expect(signal.aborted).toBe(true)
  await act(async () => finish(json([owner])))
})
it('reloads after a calendar is removed externally', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner]))
    .mockResolvedValueOnce(json({}, 404))
    .mockResolvedValueOnce(json([]))
  mount()
  await chooseCalendarAction('Personal plans', 'Delete calendar')
  await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
  await userEvent.click(
    await screen.findByRole('button', {
      name: 'Refresh calendars to continue',
    }),
  )
  await screen.findByText('Your plans start here')
  expect(
    within(screen.getByLabelText('Your calendars')).queryByRole('button'),
  ).toBeNull()
})
