const isMissing = (value) =>
  value === null || value === undefined || (typeof value === 'string' && value.trim() === '')

// Shows a value, or "Not recorded". A real zero is shown as 0.
export default function Value({ children }) {
  if (isMissing(children)) return <span className="missing">Not recorded</span>
  return typeof children === 'number' ? children.toLocaleString('en-IN') : String(children)
}

export function Villages({ names }) {
  return <Value>{Array.isArray(names) ? names.join(', ') : null}</Value>
}

export function RecordName({ row }) {
  const isUnnamedRoad = row.recordKind === 'road' && isMissing(row.name)
  return (
    <>
      {isUnnamedRoad ? (
        <>
          <span className="missing">Road name not recorded</span>
          <small className="road-identity">
            Type: <Value>{row.type}</Value> · Village: <Villages names={row.villages} /> · ID: <Value>{row.stableId}</Value>
          </small>
        </>
      ) : (
        <Value>{row.name}</Value>
      )}
      {row.isTest === true && <strong className="test-tag">TEST ENTRY</strong>}
    </>
  )
}

export function DateValue({ value }) {
  const date = value ? new Date(value) : null
  if (!date || Number.isNaN(date.getTime())) return <Value />
  return date.toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Kolkata' })
}

// A date with no time, such as a due date. Kept in UTC so the day never shifts.
export function DayValue({ value }) {
  const date = /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') ? new Date(`${value}T00:00:00Z`) : null
  if (!date || Number.isNaN(date.getTime())) return <Value />
  return date.toLocaleDateString('en-IN', { dateStyle: 'medium', timeZone: 'UTC' })
}

export function Rupees({ value }) {
  if (!Number.isFinite(value)) return <Value />
  const paise = Number.isInteger(value) ? 0 : 2 // ₹5.50, not ₹5.5
  return `₹${value.toLocaleString('en-IN', { minimumFractionDigits: paise, maximumFractionDigits: 2 })}`
}

export function Coordinates({ location }) {
  if (!Number.isFinite(location?.latitude) || !Number.isFinite(location?.longitude)) return <Value />
  return `${location.latitude.toFixed(6)}, ${location.longitude.toFixed(6)}`
}

// A list of label and value pairs.
export function Details({ items }) {
  return (
    <dl className="details">
      {items.map(([label, content]) => <div key={label}><dt>{label}</dt><dd>{content}</dd></div>)}
    </dl>
  )
}
