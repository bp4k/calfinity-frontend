import { useEffect, useState } from 'react'
import { ApiError } from './lib/api'
import { beginLogin, clearSession, getProfile } from './lib/auth'
import type { AuthState, Profile } from './lib/auth'

function App({ initialAuth }: { initialAuth: AuthState }) {
  const [session, setSession] = useState(initialAuth.session)
  const [message, setMessage] = useState(initialAuth.message)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)

  function signOut(reason = '') {
    try {
      clearSession()
    } catch {
      /* Memory state still clears if storage is blocked. */
    }
    setSession(null)
    setProfile(null)
    setMessage(reason)
  }

  useEffect(() => {
    if (!session) return
    const controller = new AbortController()
    const timer = window.setTimeout(
      () => {
        signOut('Your session expired. Please sign in again.')
      },
      Math.max(0, session.expiresAt - Date.now()),
    )
    getProfile(session, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setProfile(value)
      })
      .catch((failure: unknown) => {
        if (controller.signal.aborted) return
        if (failure instanceof ApiError && failure.status === 401) {
          signOut('Your session expired. Please sign in again.')
        } else setError(true)
      })
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [session, attempt])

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
    <div className="app">
      <header className="topbar">
        <a className="brand" href="/">
          Calfinity<span>YOUR CALENDARS, CONNECTED</span>
        </a>
        {session && (
          <button className="secondary" onClick={() => signOut()}>
            Sign out of Calfinity
          </button>
        )}
      </header>
      <main>
        {!session ? (
          <section className="welcome" aria-labelledby="welcome-title">
            <p className="eyebrow">A LITTLE MORE IN SYNC</p>
            <h1 id="welcome-title">
              Make room for
              <br />
              what matters.
            </h1>
            <p className="intro">
              A home for your personal calendars, shared plans, and the
              traditions you keep.
            </p>
            {message && (
              <p role="status" className="notice">
                {message}
              </p>
            )}
            <button onClick={login}>
              Sign in to Calfinity <span aria-hidden="true">↗</span>
            </button>
            <p className="hint">
              Continue with your organization’s sign-in provider.
            </p>
          </section>
        ) : (
          <section className="workspace" aria-labelledby="workspace-title">
            <aside>
              <p className="eyebrow">YOUR SPACE</p>
              <h2>Calendars</h2>
              <p>Your calendars will appear here.</p>
            </aside>
            <div className="content">
              <p className="eyebrow">CALFINITY</p>
              <h1 id="workspace-title">
                {profile
                  ? `Welcome${profile.first_name ? `, ${profile.first_name}` : ''}.`
                  : 'Your workspace'}
              </h1>
              {profile ? (
                <>
                  {profile.email && (
                    <p className="account">Signed in as {profile.email}</p>
                  )}
                  <div className="empty">
                    <h2>Your plans start here.</h2>
                    <p>
                      Calendar creation and event management are coming next.
                    </p>
                  </div>
                </>
              ) : error ? (
                <div role="alert">
                  <p>
                    We couldn’t load your profile. Check your connection and try
                    again.
                  </p>
                  <button
                    onClick={() => {
                      setError(false)
                      setAttempt(attempt + 1)
                    }}
                  >
                    Try again
                  </button>
                </div>
              ) : (
                <p role="status">Loading your profile…</p>
              )}
            </div>
          </section>
        )}
      </main>
      <footer>Personal plans. Shared moments. Your calendar.</footer>
    </div>
  )
}

export default App
