import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import App from './desk/App.jsx'

// The desk remembers whether the lamp was left on. Set it before the first
// paint; the production CSP does not allow an inline script to do this.
try {
  const theme = localStorage.getItem('tasks-desk-theme')
  document.documentElement.dataset.lamp = theme === 'off' ? 'off' : 'on'
} catch (error) {
  document.documentElement.dataset.lamp = 'on'
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
)
