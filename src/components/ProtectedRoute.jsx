import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AppContext'

function homeFor(user) {
  if (!user) return '/login'
  if (user.platformAdmin || user.role === 'platformAdmin') return '/admin'
  if (user.role === 'driver' || user.role === 'operator') return '/driver'
  return '/rider'
}

export default function ProtectedRoute({ children, allowedRoles }) {
  const { user, authChecked } = useAuth()
  const location = useLocation()

  if (!authChecked) {
    return <div className="grid h-screen place-items-center text-slate-500">Loading…</div>
  }

  if (!user) {
    return <Navigate to="/login" replace state={{ from: location }} />
  }

  const allowed =
    !allowedRoles ||
    allowedRoles.includes(user.role) ||
    user.platformAdmin ||
    user.role === 'platformAdmin'

  if (!allowed) {
    return <Navigate to={homeFor(user)} replace />
  }

  return children
}
