import type { CalendarSystem } from '../lib/api/events'

import { calendarNames } from '../lib/calendar-systems'
const months = {
  HIJRI: [
    'Muharram',
    'Safar',
    'Rabi al-Awwal',
    'Rabi al-Thani',
    'Jumada al-Awwal',
    'Jumada al-Thani',
    'Rajab',
    'Sha’ban',
    'Ramadan',
    'Shawwal',
    'Dhu al-Qi’dah',
    'Dhu al-Hijjah',
  ],
  MALAYALAM: [
    'Chingam',
    'Kanni',
    'Thulam',
    'Vrischikam',
    'Dhanu',
    'Makaram',
    'Kumbham',
    'Meenam',
    'Medam',
    'Edavam',
    'Mithunam',
    'Karkidakam',
  ],
}

export default function SourceDateInput({
  id,
  label,
  value,
  system,
  onChange,
  required = false,
  invalid = false,
  describedBy,
}: {
  id: string
  label: string
  value: string
  system: CalendarSystem
  onChange: (value: string) => void
  required?: boolean
  invalid?: boolean
  describedBy?: string
}) {
  if (system === 'GREGORIAN')
    return (
      <>
        <label htmlFor={id}>{label}</label>
        <input
          id={id}
          type="date"
          value={value}
          onChange={(event) => onChange(event.target.value)}
          required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      </>
    )
  const parts = value.split('-')
  function setPart(index: number, next: string) {
    const values = [parts[0] ?? '', parts[1] ?? '', parts[2] ?? '']
    values[index] = next ? next.padStart(index === 0 ? 4 : 2, '0') : ''
    onChange(values.every((part) => !part) ? '' : values.join('-'))
  }
  return (
    <fieldset className="source-date-input" aria-describedby={describedBy}>
      <legend>
        {label} · {calendarNames[system]}
      </legend>
      <div className="source-date-parts">
        <div>
          <label htmlFor={`${id}-year`}>{label} year</label>
          <input
            id={`${id}-year`}
            type="number"
            min="1"
            max="9999"
            step="1"
            value={parts[0] ? Number(parts[0]) : ''}
            onChange={(event) => setPart(0, event.target.value)}
            required={required}
            aria-invalid={invalid}
          />
        </div>
        <div>
          <label htmlFor={`${id}-month`}>{label} month</label>
          <select
            id={`${id}-month`}
            value={parts[1] ? Number(parts[1]) : ''}
            onChange={(event) => setPart(1, event.target.value)}
            required={required}
            aria-invalid={invalid}
          >
            <option value="">Choose month</option>
            {months[system].map((month, index) => (
              <option key={month} value={index + 1}>
                {index + 1} · {month}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor={`${id}-day`}>{label} day</label>
          <input
            id={`${id}-day`}
            type="number"
            min="1"
            max={system === 'HIJRI' ? 30 : 32}
            step="1"
            value={parts[2] ? Number(parts[2]) : ''}
            onChange={(event) => setPart(2, event.target.value)}
            required={required}
            aria-invalid={invalid}
          />
        </div>
      </div>
      {!required && value && (
        <button type="button" onClick={() => onChange('')}>
          Clear {label.toLowerCase()}
        </button>
      )}
    </fieldset>
  )
}
