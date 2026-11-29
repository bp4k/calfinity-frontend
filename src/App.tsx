import { useEffect, useState } from 'react'
import CalendarWorkspace from './pages/CalendarWorkspace'
import { beginLogin, getProfile } from './lib/auth'
import type { LoginResult, Profile } from './lib/auth'

function App({ initialAuth }: { initialAuth: LoginResult }) {
  const [message, setMessage] = useState(initialAuth.message)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState(false)

  useEffect(() => {
    if (!initialAuth.accessToken) return
    const controller = new AbortController()
    getProfile(initialAuth.accessToken, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setProfile(value)
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileError(true)
      })
    return () => controller.abort()
  }, [initialAuth.accessToken])

  function login() {
    try {
      beginLogin()
    } catch {
      setMessage(
        'Unable to start login. Enable browser session storage and try again.',
      )
    }
  }

  return (
    <main>
      <header className="brand">
        <h1>
          Calfinity<span>.</span>
        </h1>
        <p>Your calendars, connected.</p>
      </header>
      <section aria-label="Account">
        {message && <p role="alert">{message}</p>}
        {!initialAuth.accessToken ? (
          <button onClick={login}>Sign in to Calfinity</button>
        ) : profileError ? (
          <p role="alert">Unable to load your profile. Please sign in again.</p>
        ) : profile ? (
          <>
            <p>
              Signed in{profile.first_name ? ` as ${profile.first_name}` : ''}.
            </p>
            {profile.email && <p>{profile.email}</p>}
          </>
        ) : (
          <p role="status">Loading your profile…</p>
        )}
        {profileError && <button onClick={login}>Sign in to Calfinity</button>}
      </section>
      {initialAuth.accessToken && profile && !profileError ? (
        <CalendarWorkspace
          key={initialAuth.accessToken}
          accessToken={initialAuth.accessToken}
          onLogin={login}
        />
      ) : !initialAuth.accessToken ? (
        <section className="welcome" aria-label="Welcome">
          <h2>
            A little more organized.
            <br />A lot more connected.
          </h2>
          <p>Sign in to manage your personal and shared calendars.</p>
        </section>
      ) : null}
    </main>
  )
}

export default App
