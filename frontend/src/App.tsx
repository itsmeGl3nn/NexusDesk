import { lazy, useEffect } from 'react'
import { SESSION_EXPIRED, SESSION_KEY } from './services/session'
import { Routes, Route, Navigate } from 'react-router-dom'
import LandingPage from './pages/LandingPage'
import ProtectedRoute from './components/ProtectedRoute'
import { useAuthStore } from './store/authStore'

const LoginPage = lazy(() => import('./pages/LoginPage'))
const DashboardLayout = lazy(() => import('./components/layout/DashboardLayout'))
const DashboardPage = lazy(() => import('./pages/DashboardPage'))
const TicketsPage = lazy(() => import('./pages/TicketsPage'))
const ContactPage = lazy(() => import('./pages/ContactPage'))
const CallsPage = lazy(() => import('./pages/CallsPage'))
const AuditPage = lazy(() => import('./pages/AuditPage'))

function App() {
  const { isAuthenticated, user, expiresAt, logout, syncSession } = useAuthStore();
  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === SESSION_KEY || event.key === null) syncSession();
    };
    window.addEventListener('focus', syncSession);
    window.addEventListener('storage', onStorage);
    window.addEventListener(SESSION_EXPIRED, logout);
    const timer = expiresAt ? window.setTimeout(syncSession, Math.max(0, expiresAt - Date.now())) : undefined;
    return () => {
      window.removeEventListener('focus', syncSession);
      window.removeEventListener('storage', onStorage);
      window.removeEventListener(SESSION_EXPIRED, logout);
      window.clearTimeout(timer);
    };
  }, [expiresAt, logout, syncSession]);
  return (
    <Routes>
      <Route path="/" element={<LandingPage signedIn={isAuthenticated} />} />
      <Route path="/login" element={isAuthenticated ? <Navigate to="/dashboard" replace /> : <LoginPage />} />
      <Route element={<ProtectedRoute><DashboardLayout key={user?.id} /></ProtectedRoute>}>
        <Route path="/dashboard" element={<DashboardPage />} />
        <Route path="/tickets" element={<TicketsPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/calls" element={<CallsPage />} />
        <Route path="/audit" element={<ProtectedRoute roles={['admin', 'supervisor']}><AuditPage /></ProtectedRoute>} />
        <Route path="/customers" element={<DashboardPage />} />
        <Route path="/analytics" element={<DashboardPage />} />
      </Route>
      <Route path="*" element={<Navigate to={isAuthenticated ? "/dashboard" : "/login"} replace />} />
    </Routes>
  )
}

export default App
