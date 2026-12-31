import { AccessRefused } from '../components/States.jsx'
import { mayOpen } from '../config/roles.js'
import { useAuth } from './AuthProvider.jsx'

// Stops a page before it loads anything. The server still checks every call.
export default function RequireRole({ section, children }) {
  const { user } = useAuth()
  return mayOpen(user.role, section) ? children : <AccessRefused />
}
