import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router'
import { useConfig } from '../api/config'
import { describeError } from '../api/errors'
import { useUser } from '../features/auth/AuthProvider'
import LiveProvider from '../features/live/LiveProvider'
import { menuFor, roleLabel } from '../features/auth/roles'
import Icon from './Icon'
import Value, { DateText } from './Value'

export default function AppShell() {
  const { user, signOut } = useUser()
  const { pathname } = useLocation()
  const [menuOpenAt, setMenuOpenAt] = useState<string | null>(null)
  const isMenuOpen = menuOpenAt === pathname // moving to another page closes it

  // After moving to another page, keyboard and screen reader users start at its content.
  const main = useRef<HTMLElement>(null)
  const lastPath = useRef(pathname)
  useEffect(() => {
    if (lastPath.current !== pathname) main.current?.focus()
    lastPath.current = pathname
  }, [pathname])

  return (
    <div className="flex min-h-dvh flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:z-10 focus:bg-white focus:p-3">Skip to content</a>
      <header className="border-b border-line print:hidden">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 px-4">
          <p className="py-2 leading-tight"><strong className="text-brand">ASR ATLAS</strong><br /><small className="text-muted">ITDA Paderu</small></p>
          <button type="button" className="btn ml-auto md:hidden" aria-expanded={isMenuOpen} aria-controls="menu" onClick={() => setMenuOpenAt(isMenuOpen ? null : pathname)}>
            <Icon name="menu" /> Menu
          </button>
          <div id="menu" className={`${isMenuOpen ? 'flex' : 'hidden'} w-full flex-col gap-x-6 pb-3 md:flex md:w-auto md:grow md:flex-row md:items-center md:pb-0`}>
            <nav aria-label="Main" className="flex flex-col md:flex-row">
              {menuFor(user.role).map(({ path, label }) => (
                <NavLink key={path} to={path} end className={({ isActive }) =>
                  `flex min-h-12 items-center border-l-4 px-3 text-ink no-underline hover:underline md:border-b-3 md:border-l-0 ${isActive ? 'border-brand font-semibold' : 'border-transparent'}`}>
                  {label}
                </NavLink>
              ))}
            </nav>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-3 md:ml-auto md:border-0 md:pt-0">
              <p className="text-sm leading-snug"><strong><Value>{user.name}</Value></strong><br />{roleLabel(user.role)} · <Value>{user.jurisdiction?.name}</Value></p>
              <button type="button" className="btn" onClick={signOut}>Sign out</button>
            </div>
          </div>
        </div>
      </header>
      <OfflineNotice />
      <main id="main" ref={main} tabIndex={-1} className="mx-auto w-full max-w-7xl grow px-4 py-5 outline-none print:max-w-none print:p-0">
        <LiveProvider><Outlet /></LiveProvider>
      </main>
      <Footer />
    </div>
  )
}

function subscribe(onChange: () => void) {
  window.addEventListener('online', onChange)
  window.addEventListener('offline', onChange)
  return () => { window.removeEventListener('online', onChange); window.removeEventListener('offline', onChange) }
}

function OfflineNotice() {
  const isOnline = useSyncExternalStore(subscribe, () => navigator.onLine)
  return (
    <div role="status" className="print:hidden">
      {!isOnline && <p className="flex items-center justify-center gap-2 border-b border-suspected px-4 py-2 font-medium"><Icon name="warning" className="text-suspected" /> No internet connection. What you see may be out of date.</p>}
    </div>
  )
}

function Footer() {
  const { data, error, isPending, refetch } = useConfig()
  return (
    <footer className="border-t border-line text-sm text-muted print:hidden">
      <div className="mx-auto flex min-h-12 max-w-7xl flex-wrap items-center gap-x-6 gap-y-1 px-4 py-2">
        {isPending && <span role="status">Loading data release…</span>}
        {data && <><span>Data release: <Value>{data.releaseVersion}</Value></span><span>Data cut-off: <DateText value={data.cutOffDate} /></span></>}
        {error && !data && <><span role="alert">Data release not available. {describeError(error).title}.</span><button type="button" className="btn" onClick={() => refetch()}>Retry</button></>}
      </div>
    </footer>
  )
}
