import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { restoreSession } from './lib/auth'

const initialAuth = restoreSession()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialAuth={initialAuth} />
  </StrictMode>,
)
