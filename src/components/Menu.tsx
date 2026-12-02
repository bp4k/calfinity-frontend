import { useRef } from 'react'
import type { ReactElement, ReactNode } from 'react'
import {
  Button,
  Menu as FluentMenu,
  MenuItem as FluentMenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
} from '@fluentui/react-components'
import type { ButtonProps, MenuProps } from '@fluentui/react-components'
import Icon from './Icons'
import type { IconName } from './Icons'

export interface MenuItem {
  label: string
  icon?: IconName
  onSelect: () => void
  disabled?: boolean
  danger?: boolean
}

/**
 * A Fluent menu button: a Fluent Button that opens a Fluent Menu of actions.
 */
export default function Menu({
  label,
  trigger,
  triggerTitle,
  triggerAppearance = 'subtle',
  triggerClassName,
  header,
  items,
  disabled,
  positioning = 'below-end',
}: {
  label: string
  /** The trigger button's icon (an Icon, Avatar, …). */
  trigger: ReactElement
  triggerTitle?: string
  triggerAppearance?: ButtonProps['appearance']
  triggerClassName?: string
  header?: ReactNode
  items: MenuItem[]
  disabled?: boolean
  positioning?: MenuProps['positioning']
}) {
  const button = useRef<HTMLButtonElement>(null)
  return (
    <FluentMenu positioning={positioning}>
      <MenuTrigger disableButtonEnhancement>
        <Button
          ref={button}
          appearance={triggerAppearance}
          className={triggerClassName}
          icon={trigger}
          aria-label={label}
          title={triggerTitle ?? label}
          disabled={disabled}
        />
      </MenuTrigger>
      <MenuPopover className="menu-popover">
        {header && <div className="menu-header">{header}</div>}
        <MenuList aria-label={label}>
          {items.map((item) => (
            <FluentMenuItem
              key={item.label}
              icon={item.icon && <Icon name={item.icon} size={18} />}
              className={item.danger ? 'menu-item-danger' : undefined}
              disabled={item.disabled}
              onClick={() => {
                // Give focus back to the trigger first so a dialog opened by the
                // action returns focus there when it closes.
                button.current?.focus()
                item.onSelect()
              }}
            >
              {item.label}
            </FluentMenuItem>
          ))}
        </MenuList>
      </MenuPopover>
    </FluentMenu>
  )
}
