import { Caption1, Subtitle2 } from '@fluentui/react-components'
import Avatar from './Avatar'
import Menu from './Menu'
import type { MenuItem } from './Menu'
import type { Profile } from '../lib/auth'

/** The account button in the top bar: the person's picture, opening their account actions. */
export default function ProfileMenu({
  profile,
  onLocalSettings,
  onConnectApp,
  onSignOut,
  signOutDisabled,
}: {
  profile: Profile | null
  onLocalSettings: () => void
  /** Omitted while the workspace is unavailable. */
  onConnectApp?: () => void
  onSignOut: () => void
  signOutDisabled?: boolean
}) {
  const fullName = [profile?.first_name, profile?.last_name]
    .filter(Boolean)
    .join(' ')
  const items: MenuItem[] = [
    { label: 'Local settings', icon: 'settings', onSelect: onLocalSettings },
  ]
  if (onConnectApp)
    items.push({
      label: 'Connect a calendar app',
      icon: 'sync',
      onSelect: onConnectApp,
    })
  items.push({
    label: 'Sign out',
    icon: 'logout',
    onSelect: onSignOut,
    disabled: signOutDisabled,
  })
  return (
    <Menu
      label="Account menu"
      triggerTitle={
        profile?.email ? `Account: ${profile.email}` : 'Account menu'
      }
      triggerAppearance="transparent"
      triggerClassName="avatar-button"
      trigger={
        <Avatar
          email={profile?.email ?? null}
          name={fullName || profile?.email}
        />
      }
      header={
        <div className="profile-summary">
          <Avatar
            email={profile?.email ?? null}
            name={fullName || profile?.email}
            size={56}
          />
          <Subtitle2 as="p">
            {fullName ? `Hi, ${profile?.first_name || fullName}!` : 'Welcome!'}
          </Subtitle2>
          {profile?.email && (
            <Caption1 as="p" className="muted">
              {profile.email}
            </Caption1>
          )}
        </div>
      }
      items={items}
    />
  )
}
