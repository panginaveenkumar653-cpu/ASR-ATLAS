import { Link } from 'react-router'

export default function NotFoundPage() {
  return (
    <div className="state">
      <h1>Page not found</h1>
      <p><Link to="/">Go to my start page</Link></p>
    </div>
  )
}
