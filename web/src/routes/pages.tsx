import { Link, useRouteError } from 'react-router'
import { ErrorState } from '../components/States'

export function NotFoundPage() {
  return (
    <>
      <title>Page not found · ASR ATLAS</title>
      <h1 className="mb-3">Page not found</h1>
      <p><Link to="/">Go to the start page</Link></p>
    </>
  )
}

export function PageCrash() {
  const error = useRouteError()
  return <div className="p-4"><ErrorState error={error} onRetry={() => window.location.reload()} /></div>
}
