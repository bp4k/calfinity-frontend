import { describe, expect, it } from 'vitest'
import { displayEvent, visibleRange } from './dates'
import type { Occurrence } from './dates'

const occurrence: Occurrence = {
  eventId: 'series',
  calendarId: 'calendar',
  title: 'Holiday',
  allDay: true,
  gregorianStart: '2026-11-29T00:00:00Z',
  gregorianEnd: '2026-11-30T00:00:00Z',
}

describe('calendar dates', () => {
  it('preserves all-day calendar dates independently of the browser offset', () => {
    const event = displayEvent(occurrence)
    expect([
      event.start.getFullYear(),
      event.start.getMonth(),
      event.start.getDate(),
      event.start.getHours(),
    ]).toEqual([2026, 10, 29, 0])
    expect(event.end.getDate()).toBe(30)
  })

  it('preserves exact instants for timed events', () => {
    const event = displayEvent({ ...occurrence, allDay: false })
    expect(event.start.getTime()).toBe(Date.parse(occurrence.gregorianStart))
  })

  it('distinguishes occurrences of the same series', () => {
    expect(displayEvent(occurrence).id).not.toBe(
      displayEvent({
        ...occurrence,
        gregorianStart: '2026-12-29T00:00:00Z',
        gregorianEnd: '2026-12-30T00:00:00Z',
      }).id,
    )
  })

  it('rejects invalid and reversed dates', () => {
    expect(() =>
      displayEvent({ ...occurrence, allDay: false, gregorianStart: 'invalid' }),
    ).toThrow()
    expect(() =>
      displayEvent({ ...occurrence, gregorianEnd: occurrence.gregorianStart }),
    ).toThrow()
  })

  it('includes adjacent-month cells in the month query', () => {
    const range = visibleRange(new Date(2026, 10, 15), 'month')
    expect(new Date(range.start).getTime()).toBeLessThanOrEqual(
      new Date(2026, 10, 1).getTime(),
    )
    expect(new Date(range.end).getTime()).toBeGreaterThanOrEqual(
      new Date(2026, 11, 6).getTime(),
    )
  })

  it('includes local day boundaries across daylight saving time', () => {
    const range = visibleRange(new Date(2026, 10, 1), 'day')
    expect(new Date(range.start).getTime()).toBeLessThanOrEqual(
      new Date(2026, 10, 1).getTime(),
    )
    expect(new Date(range.end).getTime()).toBeGreaterThanOrEqual(
      new Date(2026, 10, 2).getTime(),
    )
  })
})
