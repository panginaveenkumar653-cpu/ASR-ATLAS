import { NavLink, Outlet, useLocation } from 'react-router'
import { useAuth } from '../auth/AuthProvider.jsx'
import { areasText, menuFor, roleLabel } from '../config/roles.js'
import ErrorBoundary from './ErrorBoundary.jsx'
import Value from './Value.jsx'

export default function Layout() {
  const { user, signOut } = useAuth()
  const { pathname, key } = useLocation()
  return (
    <>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <div className="site-name">
          <strong>ASR ATLAS</strong>
          <span>ITDA Paderu</span>
        </div>
        <nav aria-label="Main">
          {menuFor(user.role).map(({ to, label }) => <NavLink key={to} to={to}>{label}</NavLink>)}
        </nav>
        <div className="who">
          <span><strong><Value>{user.name}</Value></strong><br />{roleLabel(user.role)} · {areasText(user)}</span>
          <button type="button" onClick={signOut}>Sign out</button>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <ErrorBoundary key={pathname} resetKey={key}>
          <Outlet />
        </ErrorBoundary>
      </main>
    </>
  )
}
