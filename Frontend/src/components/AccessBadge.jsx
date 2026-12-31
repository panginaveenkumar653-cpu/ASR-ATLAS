import { ACCESS } from '../config/access.js'
import Value from './Value.jsx'

export default function AccessBadge({ value }) {
  const access = ACCESS[value]
  if (!access) return <Value>{value}</Value>
  return (
    <span className="badge" style={{ color: access.color }}>
      <span aria-hidden="true">{access.symbol}</span> {access.label}
    </span>
  )
}
