import {
  Button,
  Checkbox,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogTitle,
  Field,
  Radio,
  RadioGroup,
  Text,
} from '@fluentui/react-components'
import Modal from './Modal'
import type { LocalSettings, ThemeChoice } from '../lib/local-settings'

const THEMES: [ThemeChoice, string, string][] = [
  ['light', 'Light', 'Always use the light theme.'],
  ['dark', 'Dark', 'Always use the dark theme.'],
  ['system', 'System', 'Match your device’s setting.'],
]

/** Appearance preferences stored only in this browser; changes apply immediately. */
export default function LocalSettingsDialog({
  settings,
  onChange,
  onClose,
}: {
  settings: LocalSettings
  onChange: (settings: LocalSettings) => void
  onClose: () => void
}) {
  return (
    <Modal label="Local settings" onDismiss={onClose}>
      <DialogBody>
        <DialogTitle>Local settings</DialogTitle>
        <DialogContent className="settings-content">
          <Text as="p" className="muted">
            These preferences are saved in this browser only and are not synced
            to your account.
          </Text>
          <Field label="Theme">
            <RadioGroup
              layout="horizontal-stacked"
              className="theme-options"
              value={settings.theme}
              onChange={(_, data) =>
                onChange({ ...settings, theme: data.value as ThemeChoice })
              }
            >
              {THEMES.map(([value, label, hint]) => (
                <Radio
                  key={value}
                  value={value}
                  className="theme-option"
                  label={{
                    children: (
                      <>
                        <span
                          className={`theme-preview theme-preview-${value}`}
                          aria-hidden="true"
                        />
                        {label}
                        <span className="sr-only"> — {hint}</span>
                      </>
                    ),
                  }}
                />
              ))}
            </RadioGroup>
          </Field>
          <Field label="Motion">
            <Checkbox
              label="Disable animations"
              checked={settings.reduceMotion}
              onChange={(_, data) =>
                onChange({ ...settings, reduceMotion: data.checked === true })
              }
            />
          </Field>
        </DialogContent>
        <DialogActions>
          <Button appearance="primary" onClick={onClose}>
            Done
          </Button>
        </DialogActions>
      </DialogBody>
    </Modal>
  )
}
