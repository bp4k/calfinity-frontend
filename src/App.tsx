import { useEffect, useState } from 'react'
import CalendarWorkspace from './pages/CalendarWorkspace'
import Icon from './components/Icons'
import { beginLogin, getProfile } from './lib/auth'
import type { LoginResult, Profile } from './lib/auth'

const WIDE_LAYOUT = '(min-width: 900px)'

function prefersOpenSidebar() {
  return typeof window === 'undefined' ||
    typeof window.matchMedia !== 'function'
    ? true
    : window.matchMedia(WIDE_LAYOUT).matches
}

function Logo() {
  return (
    <svg
      className="logo"
      width="36"
      height="36"
      viewBox="0 0 36 36"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="3" y="5" width="30" height="28" rx="6" fill="var(--primary)" />
      <rect
        x="3"
        y="5"
        width="30"
        height="9"
        rx="6"
        fill="var(--primary-strong)"
      />
      <rect x="3" y="10" width="30" height="4" fill="var(--primary-strong)" />
      <rect
        x="10"
        y="2"
        width="3"
        height="7"
        rx="1.5"
        fill="var(--primary-strong)"
      />
      <rect
        x="23"
        y="2"
        width="3"
        height="7"
        rx="1.5"
        fill="var(--primary-strong)"
      />
      <text
        x="18"
        y="28.5"
        textAnchor="middle"
        fontSize="13"
        fontWeight="700"
        fill="#fff"
        fontFamily="inherit"
      >
        {new Date().getDate()}
      </text>
    </svg>
  )
}

function App({ initialAuth }: { initialAuth: LoginResult }) {
  const [message, setMessage] = useState(initialAuth.message)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(prefersOpenSidebar)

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

  const showWorkspace = !!initialAuth.accessToken && !!profile && !profileError
  const initial = (profile?.first_name || profile?.email || '?')
    .charAt(0)
    .toUpperCase()

  return (
    <main className={showWorkspace ? 'app is-workspace' : 'app'}>
      <header className="topbar">
        {showWorkspace && (
          <button
            className="icon-button"
            aria-label="Main menu"
            title="Main menu"
            aria-expanded={sidebarOpen}
            aria-controls="calendar-sidebar"
            onClick={() => setSidebarOpen((value) => !value)}
          >
            <Icon name="menu" size={24} />
          </button>
        )}
        <div className="brand">
          <Logo />
          <h1>Calfinity</h1>
          <p className="brand-tagline">Your calendars, connected.</p>
        </div>
        <section aria-label="Account" className="account">
          {initialAuth.accessToken &&
            !profileError &&
            (profile ? (
              <div className="account-chip">
                <div className="account-text">
                  <p>
                    Signed in
                    {profile.first_name ? ` as ${profile.first_name}` : ''}.
                  </p>
                  {profile.email && <p className="muted">{profile.email}</p>}
                </div>
                <span
                  className="avatar"
                  aria-hidden="true"
                  title={profile.email ?? undefined}
                >
                  {initial}
                </span>
              </div>
            ) : (
              <p role="status" className="muted">
                Loading your profile…
              </p>
            ))}
        </section>
      </header>

      {message && (
        <p role="alert" className="banner error">
          {message}
        </p>
      )}
      {profileError && (
        <div className="banner error">
          <p role="alert">Unable to load your profile. Please sign in again.</p>
          <button onClick={login}>Sign in to Calfinity</button>
        </div>
      )}

      {showWorkspace ? (
        <CalendarWorkspace
          key={initialAuth.accessToken}
          accessToken={initialAuth.accessToken!}
          onLogin={login}
          sidebarOpen={sidebarOpen}
          onSidebarClose={() => setSidebarOpen(false)}
        />
      ) : !initialAuth.accessToken ? (
        <section className="welcome" aria-label="Welcome">
          <div className="welcome-copy">
            <h2>
              A little more organized.
              <br />A lot more connected.
            </h2>
            <p>Sign in to manage your personal and shared calendars.</p>
            <button className="primary large" onClick={login}>
              Sign in to Calfinity
            </button>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="welcome-art-header">
              {['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((day, index) => (
                <span key={index}>{day}</span>
              ))}
            </div>
            <div className="welcome-art-grid">
              <span className="art-event a">Stand-up</span>
              <span className="art-event b">Lunch with Sam</span>
              <span className="art-event c">Study group</span>
              <span className="art-event d">Family dinner</span>
              <span className="art-event e">Gym</span>
            </div>
          </div>
        </section>
      ) : null}
    </main>
  )
}

export default App
