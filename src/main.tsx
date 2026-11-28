import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { readLoginCallback } from './lib/auth'

const initialAuth = readLoginCallback()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App initialAuth={initialAuth} />
  </StrictMode>,
)
