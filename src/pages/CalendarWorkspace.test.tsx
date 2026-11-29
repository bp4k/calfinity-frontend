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
it('loads owned/shared calendars and hides settings for viewers and editors', async () => {
  fetcher.mockResolvedValue(
    json([
      owner,
      shared,
      { ...shared, id: 'three', name: 'Study', currentUserRole: 'EDITOR' },
    ]),
  )
  mount()
  expect(screen.getByText('Loading calendars…')).toBeTruthy()
  await screen.findByRole('heading', { name: owner.name })
  expect(
    screen
      .getByRole('button', { name: /Personal plans/ })
      .getAttribute('aria-pressed'),
  ).toBe('true')
  for (const name of ['Family', 'Study']) {
    await userEvent.click(
      screen.getByRole('button', { name: new RegExp(name) }),
    )
    expect(screen.queryByRole('button', { name: 'Edit calendar' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete calendar' })).toBeNull()
  }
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
  expect(screen.getByRole('heading', { name: owner.name })).toBeTruthy()
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    name: 'Personal plans',
    type: 'PERSONAL',
    color: '#4285F4',
  })
})
it('defaults new calendars to group when a personal calendar exists', async () => {
  fetcher.mockResolvedValue(json([owner]))
  mount()
  await screen.findByRole('heading', { name: owner.name })
  await userEvent.click(screen.getByRole('button', { name: 'New calendar' }))
  expect(
    (screen.getByLabelText('Calendar type') as HTMLSelectElement).value,
  ).toBe('GROUP')
  expect(
    (screen.getByRole('option', { name: 'Personal' }) as HTMLOptionElement)
      .disabled,
  ).toBe(true)
})
it('edits name and color, then deletes only after confirmation', async () => {
  fetcher
    .mockResolvedValueOnce(json([owner, shared]))
    .mockResolvedValueOnce(
      json({ ...owner, name: 'Renamed', color: '#123456' }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
  mount()
  await userEvent.click(
    await screen.findByRole('button', { name: 'Edit calendar' }),
  )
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
  await userEvent.click(screen.getByRole('button', { name: 'Delete calendar' }))
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Keep calendar' }))
  expect(fetcher).toHaveBeenCalledTimes(2)
  await userEvent.click(screen.getByRole('button', { name: 'Delete calendar' }))
  await userEvent.click(screen.getByRole('button', { name: 'Confirm delete' }))
  await screen.findByText('Calendar deleted.')
  expect(screen.getByRole('heading', { name: 'Family' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /Renamed/ })).toBeNull()
})
it('retries failed loading', async () => {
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
  await userEvent.click(
    await screen.findByRole('button', { name: 'Delete calendar' }),
  )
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
  await userEvent.click(
    await screen.findByRole('button', { name: 'Delete calendar' }),
  )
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
