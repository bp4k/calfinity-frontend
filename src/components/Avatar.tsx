import { useEffect, useState } from 'react'
import { Avatar as FluentAvatar } from '@fluentui/react-components'
import type { AvatarProps } from '@fluentui/react-components'

/** Gravatar accepts a SHA-256 hash of the trimmed, lower-cased email address. */
async function gravatarUrl(email: string, size: number) {
  const bytes = new TextEncoder().encode(email.trim().toLowerCase())
  const digest = await crypto.subtle.digest('SHA-256', bytes)
  const hash = Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('')
  return `https://www.gravatar.com/avatar/${hash}?d=identicon&s=${size * 2}`
}

/**
 * A Fluent Avatar showing the person's Gravatar (an identicon for addresses
 * without a picture). Fluent shows initials until the image loads or if it
 * fails.
 */
export default function Avatar({
  email,
  name,
  size = 32,
  ...props
}: Omit<AvatarProps, 'image' | 'name' | 'size'> & {
  email: string | null
  name?: string | null
  size?: AvatarProps['size']
}) {
  const [image, setImage] = useState<{ email: string; url: string } | null>(
    null,
  )
  const pixels = size ?? 32
  useEffect(() => {
    if (!email || typeof crypto === 'undefined' || !crypto.subtle) return
    let active = true
    gravatarUrl(email, pixels)
      .then((url) => {
        if (active) setImage({ email, url })
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [email, pixels])

  const url = image && image.email === email ? image.url : undefined
  return (
    <FluentAvatar
      aria-hidden="true"
      color="colorful"
      {...props}
      name={name || email || undefined}
      size={size}
      image={url ? { src: url, referrerPolicy: 'no-referrer' } : undefined}
    />
  )
}
