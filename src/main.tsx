import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  const syncTheme = (matches: boolean) => {
    document.documentElement.classList.toggle('dark', matches)
  }
  syncTheme(mediaQuery.matches)
  mediaQuery.addEventListener('change', (event) => syncTheme(event.matches))
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
)
