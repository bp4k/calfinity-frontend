import { useState } from 'react'
import {
  addDays,
  addMonths,
  format,
  isSameDay,
  isSameMonth,
  isToday,
  startOfMonth,
  startOfWeek,
} from 'date-fns'
import Icon from '../components/Icons'

const WEEKDAYS = ['S', 'M', 'T', 'W', 'T', 'F', 'S']

/** Compact month picker for the sidebar. Always shows six weeks so its height is stable. */
export default function MiniMonth({
  value,
  onChange,
}: {
  value: Date
  onChange: (date: Date) => void
}) {
  const [month, setMonth] = useState(() => startOfMonth(value))
  const [tracked, setTracked] = useState(value)
  // Follow the main calendar when it navigates to another month.
  if (tracked !== value) {
    setTracked(value)
    if (!isSameMonth(value, month)) setMonth(startOfMonth(value))
  }
  const first = startOfWeek(month)
  const days = Array.from({ length: 42 }, (_, index) => addDays(first, index))

  return (
    <section className="mini-month" aria-label="Date picker">
      <div className="mini-month-header">
        <span className="mini-month-title">{format(month, 'MMMM yyyy')}</span>
        <button
          type="button"
          className="icon-button small"
          aria-label="Previous month"
          title="Previous month"
          onClick={() => setMonth((current) => addMonths(current, -1))}
        >
          <Icon name="chevronLeft" size={18} />
        </button>
        <button
          type="button"
          className="icon-button small"
          aria-label="Next month"
          title="Next month"
          onClick={() => setMonth((current) => addMonths(current, 1))}
        >
          <Icon name="chevronRight" size={18} />
        </button>
      </div>
      <div className="mini-month-grid">
        {WEEKDAYS.map((day, index) => (
          <span key={index} className="mini-month-weekday" aria-hidden="true">
            {day}
          </span>
        ))}
        {days.map((day) => (
          <button
            key={day.toISOString()}
            type="button"
            className={[
              'mini-month-day',
              isSameMonth(day, month) ? '' : 'is-outside',
              isToday(day) ? 'is-today' : '',
              isSameDay(day, value) ? 'is-selected' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-label={format(day, 'EEEE, MMMM d, yyyy')}
            aria-current={isToday(day) ? 'date' : undefined}
            onClick={() => onChange(day)}
          >
            {format(day, 'd')}
          </button>
        ))}
      </div>
    </section>
  )
}
