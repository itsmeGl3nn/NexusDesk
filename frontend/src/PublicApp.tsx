import { Navigate, Route, Routes } from 'react-router-dom'
import LandingPage from './pages/LandingPage'

export default function PublicApp() {
  return (
    <Routes>
      <Route path="/" element={<LandingPage signedIn={false} />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}
