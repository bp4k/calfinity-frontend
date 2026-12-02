import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { readLoginCallback } from './lib/auth'
import type { LoginResult } from './lib/auth'
import { applySettings, loadSettings } from './lib/local-settings'
import { restoreSession } from './lib/session'

// Apply the saved theme before the first paint to avoid a flash of the wrong one.
applySettings(loadSettings())

/** A fresh login callback wins; otherwise resume the session saved before a reload. */
function initialAuthentication(): LoginResult {
  const callback = readLoginCallback()
  if (callback.accessToken || callback.message) return callback
  const restored = restoreSession()
  return restored ? { ...restored, message: '' } : callback
}
const initialAuth = initialAuthentication()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialAuth={initialAuth} />
  </StrictMode>,
)
