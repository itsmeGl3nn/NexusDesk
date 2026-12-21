import { lazy, StrictMode, Suspense } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter } from 'react-router-dom'
import './index.css'

// Pick a single application for the lifetime of this document. Enter and exit
// the trial with full navigations so its routes never share a session or store.
const trial = /^\/try(?:\/|$)/.test(window.location.pathname)
const App = trial
  ? lazy(() => import('./trial/TrialApp'))
  : import.meta.env.VITE_PUBLIC_TRIAL_ONLY === 'true'
    ? lazy(() => import('./PublicApp'))
    : lazy(() => import('./App'))

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter basename={trial ? '/try' : '/'}>
      <Suspense fallback={<p role="status" className="p-6">Loading NexusDesk…</p>}>
        <App />
      </Suspense>
    </BrowserRouter>
  </StrictMode>,
)
