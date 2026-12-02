import { useEffect, useState, useSyncExternalStore } from 'react'
import {
  Button,
  Caption1,
  Card,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogTitle,
  FluentProvider,
  LargeTitle,
  Spinner,
  Subtitle2,
  Title3,
  webDarkTheme,
  webLightTheme,
} from '@fluentui/react-components'
import { MotionBehaviourProvider } from '@fluentui/react-motion'
import CalendarWorkspace from './pages/CalendarWorkspace'
import Icon from './components/Icons'
import LocalSettingsDialog from './components/LocalSettingsDialog'
import Modal from './components/Modal'
import ProfileMenu from './components/ProfileMenu'
import { ErrorBar } from './components/ui'
import { applySettings, loadSettings, saveSettings } from './lib/local-settings'
import { beginLogin, getProfile } from './lib/auth'
import type { LoginResult, Profile } from './lib/auth'
import { api } from './lib/api'
import { startSession, endSession } from './lib/session'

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
      <rect className="logo-body" x="3" y="5" width="30" height="28" rx="6" />
      <rect className="logo-band" x="3" y="5" width="30" height="9" rx="6" />
      <rect className="logo-band" x="3" y="10" width="30" height="4" />
      <rect className="logo-band" x="10" y="2" width="3" height="7" rx="1.5" />
      <rect className="logo-band" x="23" y="2" width="3" height="7" rx="1.5" />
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
  const [auth, setAuth] = useState(initialAuth)
  const [message, setMessage] = useState(initialAuth.message)
  const [confirmLogout, setConfirmLogout] = useState(false)
  const [signingOut, setSigningOut] = useState(false)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState(false)
  const [sidebarOpen, setSidebarOpen] = useState(prefersOpenSidebar)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [calDavOpen, setCalDavOpen] = useState(false)
  const [settings, setSettings] = useState(loadSettings)

  useEffect(() => {
    applySettings(settings)
    saveSettings(settings)
  }, [settings])

  useEffect(() => {
    if (!auth.accessToken) return
    return startSession(
      { ...auth, accessToken: auth.accessToken },
      async (refreshToken) => {
        const result = await api.request<{
          access_token: string
          token_type: string
          expires_in: number
          refresh_token?: string
        }>('session/refresh', {
          method: 'POST',
          signal: AbortSignal.timeout(20_000),
          json: { refresh_token: refreshToken },
        })
        if (
          !result?.access_token ||
          result.token_type !== 'Bearer' ||
          !Number.isFinite(result.expires_in) ||
          result.expires_in <= 0
        )
          throw new Error('Invalid session refresh response')
        return {
          accessToken: result.access_token,
          refreshToken: result.refresh_token || refreshToken,
          expiresAt: Date.now() + result.expires_in * 1000,
        }
      },
    )
  }, [auth])

  useEffect(() => {
    if (!auth.accessToken) return
    const controller = new AbortController()
    getProfile(auth.accessToken, controller.signal)
      .then((value) => {
        if (!controller.signal.aborted) setProfile(value)
      })
      .catch(() => {
        if (!controller.signal.aborted) setProfileError(true)
      })
    return () => controller.abort()
  }, [auth.accessToken])

  async function logout() {
    if (signingOut) return
    setSigningOut(true)
    const token = endSession()
    setAuth({ accessToken: null, message: '' })
    setProfile(null)
    setProfileError(false)
    setConfirmLogout(false)
    setCalDavOpen(false)
    setMessage('Signed out.')
    try {
      const refreshToken = await token
      if (refreshToken)
        await api.request('session/logout', {
          method: 'POST',
          signal: AbortSignal.timeout(20_000),
          json: { refresh_token: refreshToken },
        })
    } catch {
      setMessage(
        'Signed out locally. Server revocation could not be confirmed; your identity-provider session may still be active.',
      )
    } finally {
      setSigningOut(false)
    }
  }

  function login() {
    try {
      beginLogin()
    } catch {
      setMessage(
        'Unable to start login. Enable browser session storage and try again.',
      )
    }
  }

  const showWorkspace = !!auth.accessToken && !!profile && !profileError
  const systemDark = useSystemDark()
  const darkMode =
    settings.theme === 'dark' || (settings.theme === 'system' && systemDark)

  return (
    <FluentProvider theme={darkMode ? webDarkTheme : webLightTheme}>
      <MotionBehaviourProvider
        value={settings.reduceMotion ? 'skip' : 'default'}
      >
        <main className={showWorkspace ? 'app is-workspace' : 'app'}>
          <header className="topbar">
            {showWorkspace && (
              <Button
                appearance="subtle"
                size="large"
                icon={<Icon name="menu" size={22} />}
                aria-label="Main menu"
                title="Main menu"
                aria-expanded={sidebarOpen}
                aria-controls="calendar-sidebar"
                onClick={() => setSidebarOpen((value) => !value)}
              />
            )}
            <div className="brand">
              <Logo />
              <Title3 as="h1" className="brand-name">
                Calfinity
              </Title3>
              <Caption1 as="p" className="brand-tagline">
                Your calendars, connected.
              </Caption1>
            </div>
            <section aria-label="Account" className="account">
              {auth.accessToken && !profile && !profileError && (
                <div role="status">
                  <Spinner size="tiny" label="Loading your profile…" />
                </div>
              )}
              {auth.accessToken && (
                <ProfileMenu
                  profile={profile}
                  onLocalSettings={() => setSettingsOpen(true)}
                  onConnectApp={
                    showWorkspace ? () => setCalDavOpen(true) : undefined
                  }
                  onSignOut={() => setConfirmLogout(true)}
                  signOutDisabled={signingOut}
                />
              )}
            </section>
          </header>

          {confirmLogout && (
            <Modal label="Sign out" onDismiss={() => setConfirmLogout(false)}>
              <DialogBody>
                <DialogTitle>Sign out?</DialogTitle>
                <DialogContent>
                  Unsaved changes will be discarded. Requests already sent may
                  still complete.
                </DialogContent>
                <DialogActions>
                  <Button onClick={() => setConfirmLogout(false)}>
                    Stay signed in
                  </Button>
                  <Button appearance="primary" onClick={() => void logout()}>
                    Confirm sign out
                  </Button>
                </DialogActions>
              </DialogBody>
            </Modal>
          )}
          {settingsOpen && (
            <LocalSettingsDialog
              settings={settings}
              onChange={setSettings}
              onClose={() => setSettingsOpen(false)}
            />
          )}

          {message && <ErrorBar className="banner">{message}</ErrorBar>}
          {profileError && (
            <ErrorBar
              className="banner"
              actions={
                <Button appearance="primary" onClick={login}>
                  Sign in to Calfinity
                </Button>
              }
            >
              Unable to load your profile. Please sign in again.
            </ErrorBar>
          )}

          {showWorkspace ? (
            <CalendarWorkspace
              key={auth.accessToken}
              accessToken={auth.accessToken!}
              onLogin={login}
              sidebarOpen={sidebarOpen}
              onSidebarClose={() => setSidebarOpen(false)}
              calDavOpen={calDavOpen}
              onCalDavClose={() => setCalDavOpen(false)}
            />
          ) : !auth.accessToken ? (
            <section className="welcome" aria-label="Welcome">
              <div className="welcome-copy">
                <LargeTitle as="h2" className="welcome-title">
                  A little more organized.
                  <br />A lot more connected.
                </LargeTitle>
                <Subtitle2 as="p" className="welcome-lead">
                  Sign in to manage your personal and shared calendars.
                </Subtitle2>
                <Button
                  appearance="primary"
                  size="large"
                  shape="circular"
                  disabled={signingOut}
                  onClick={login}
                >
                  Sign in to Calfinity
                </Button>
              </div>
              <Card className="welcome-art" aria-hidden="true">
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
              </Card>
            </section>
          ) : null}
        </main>
      </MotionBehaviourProvider>
    </FluentProvider>
  )
}

/** Whether the device prefers a dark color scheme, kept up to date. */
function useSystemDark() {
  return useSyncExternalStore(
    (notify) => {
      const query = darkQuery()
      query?.addEventListener('change', notify)
      return () => query?.removeEventListener('change', notify)
    },
    () => darkQuery()?.matches ?? false,
    () => false,
  )
}
function darkQuery() {
  return typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null
}

export default App
