import { useState } from 'react'
import { Button, Text, mergeClasses } from '@fluentui/react-components'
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
        <Text weight="semibold" className="mini-month-title">
          {format(month, 'MMMM yyyy')}
        </Text>
        <Button
          appearance="subtle"
          size="small"
          shape="circular"
          icon={<Icon name="chevronLeft" size={14} />}
          aria-label="Previous month"
          title="Previous month"
          onClick={() => setMonth((current) => addMonths(current, -1))}
        />
        <Button
          appearance="subtle"
          size="small"
          shape="circular"
          icon={<Icon name="chevronRight" size={14} />}
          aria-label="Next month"
          title="Next month"
          onClick={() => setMonth((current) => addMonths(current, 1))}
        />
      </div>
      <div className="mini-month-grid">
        {WEEKDAYS.map((day, index) => (
          <span key={index} className="mini-month-weekday" aria-hidden="true">
            {day}
          </span>
        ))}
        {days.map((day) => {
          const today = isToday(day)
          const selected = isSameDay(day, value)
          return (
            <Button
              key={day.toISOString()}
              appearance={today ? 'primary' : selected ? 'secondary' : 'subtle'}
              shape="circular"
              size="small"
              className={mergeClasses(
                'mini-month-day',
                !isSameMonth(day, month) && 'is-outside',
                selected && 'is-selected',
              )}
              aria-label={format(day, 'EEEE, MMMM d, yyyy')}
              aria-current={today ? 'date' : undefined}
              onClick={() => onChange(day)}
            >
              {format(day, 'd')}
            </Button>
          )
        })}
      </div>
    </section>
  )
}
