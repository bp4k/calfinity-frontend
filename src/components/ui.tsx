/**
 * Thin extensions of Fluent UI components shared across the app. Each one
 * keeps its Fluent base props so callers can still use every Fluent option.
 */
import {
  Button,
  Dropdown,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Option,
  mergeClasses,
} from '@fluentui/react-components'
import type {
  ButtonProps,
  DropdownProps,
  MessageBarProps,
} from '@fluentui/react-components'
import type { ReactNode } from 'react'

export interface ChoiceOption {
  value: string
  label: string
  disabled?: boolean
  /** Shown before the label inside the list, e.g. a calendar color dot. */
  media?: ReactNode
}

/**
 * A Fluent Dropdown bound to one string value, used wherever a native
 * <select> used to be.
 */
export function ChoiceDropdown({
  options,
  value,
  onValueChange,
  className,
  ...props
}: Omit<
  DropdownProps,
  'value' | 'selectedOptions' | 'onOptionSelect' | 'children'
> & {
  options: ChoiceOption[]
  value: string
  onValueChange: (value: string) => void
}) {
  const selected = options.find((option) => option.value === value)
  return (
    <Dropdown
      {...props}
      className={mergeClasses('choice-dropdown', className)}
      value={selected?.label ?? ''}
      selectedOptions={selected ? [selected.value] : []}
      onOptionSelect={(_, data) => {
        if (data.optionValue !== undefined && data.optionValue !== value)
          onValueChange(data.optionValue)
      }}
    >
      {options.map((option) => (
        <Option
          key={option.value}
          value={option.value}
          text={option.label}
          disabled={option.disabled}
        >
          {option.media}
          {option.label}
        </Option>
      ))}
    </Dropdown>
  )
}

/** A primary Fluent Button styled for destructive actions. */
export function DangerButton({ className, ...props }: ButtonProps) {
  return (
    <Button
      appearance="primary"
      {...props}
      className={mergeClasses('danger-button', className)}
    />
  )
}

/**
 * A Fluent MessageBar for failures. It keeps role="alert" so screen readers
 * announce it, and shows any recovery buttons as MessageBar actions.
 */
export function ErrorBar({
  children,
  actions,
  className,
  ...props
}: Omit<MessageBarProps, 'intent'> & { actions?: ReactNode }) {
  return (
    <MessageBar
      role="alert"
      intent="error"
      layout="multiline"
      {...props}
      className={mergeClasses('error-bar', className)}
    >
      <MessageBarBody>{children}</MessageBarBody>
      {actions && <MessageBarActions>{actions}</MessageBarActions>}
    </MessageBar>
  )
}

/** A Fluent MessageBar for confirmations and progress notes (role="status"). */
export function NoticeBar({
  children,
  className,
  ...props
}: Omit<MessageBarProps, 'intent'>) {
  return (
    <MessageBar
      role="status"
      intent="success"
      layout="multiline"
      {...props}
      className={mergeClasses('notice-bar', className)}
    >
      <MessageBarBody>{children}</MessageBarBody>
    </MessageBar>
  )
}
