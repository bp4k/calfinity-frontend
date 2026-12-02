import { Button, Input, Label } from '@fluentui/react-components'
import Icon from './Icons'
import { ChoiceDropdown } from './ui'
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
      <div className="field-column">
        <Label htmlFor={id}>{label}</Label>
        <Input
          id={id}
          type="date"
          value={value}
          onChange={(_, data) => onChange(data.value)}
          required={required}
          aria-invalid={invalid}
          aria-describedby={describedBy}
        />
      </div>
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
        <Label>
          {label} · {calendarNames[system]}
        </Label>
      </legend>
      <div className="source-date-parts">
        <div className="field-column">
          <Label htmlFor={`${id}-year`} size="small">
            {label} year
          </Label>
          <Input
            id={`${id}-year`}
            type="number"
            min="1"
            max="9999"
            step="1"
            value={parts[0] ? String(Number(parts[0])) : ''}
            onChange={(_, data) => setPart(0, data.value)}
            required={required}
            aria-invalid={invalid}
          />
        </div>
        <div className="field-column">
          <Label htmlFor={`${id}-month`} size="small">
            {label} month
          </Label>
          <ChoiceDropdown
            id={`${id}-month`}
            placeholder="Choose month"
            value={parts[1] ? String(Number(parts[1])) : ''}
            onValueChange={(month) => setPart(1, month)}
            aria-invalid={invalid}
            aria-required={required}
            options={months[system].map((month, index) => ({
              value: String(index + 1),
              label: `${index + 1} · ${month}`,
            }))}
          />
        </div>
        <div className="field-column">
          <Label htmlFor={`${id}-day`} size="small">
            {label} day
          </Label>
          <Input
            id={`${id}-day`}
            type="number"
            min="1"
            max={system === 'HIJRI' ? 30 : 32}
            step="1"
            value={parts[2] ? String(Number(parts[2])) : ''}
            onChange={(_, data) => setPart(2, data.value)}
            required={required}
            aria-invalid={invalid}
          />
        </div>
      </div>
      {!required && value && (
        <Button
          type="button"
          appearance="subtle"
          size="small"
          icon={<Icon name="close" size={12} />}
          onClick={() => onChange('')}
        >
          Clear {label.toLowerCase()}
        </Button>
      )}
    </fieldset>
  )
}
