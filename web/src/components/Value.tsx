import { formatDate, formatDistance, formatMoney, formatNumber, MONEY_PATTERN } from '../lib/format'

const NotRecorded = () => <span className="text-muted italic">Not recorded</span>
// A value is there but cannot be read. Saying "Not recorded" would hide a fault.
const Unreadable = ({ what }: { what: string }) => <span className="text-halted">{what} not readable</span>

type Missing = null | undefined

/** Prints "Not recorded" for a missing value. A real 0 prints 0. Give years and IDs as text. */
export default function Value({ children }: { children: string | number | boolean | Missing }) {
  if (children === null || children === undefined) return <NotRecorded />
  if (typeof children === 'boolean') return <>{children ? 'Yes' : 'No'}</>
  if (typeof children === 'number') return Number.isFinite(children) ? <>{formatNumber(children)}</> : <NotRecorded />
  return children.trim() === '' ? <NotRecorded /> : <>{children}</>
}

/** Rupees with Indian commas. Takes the API's decimal text, never a number. */
export function Money({ amount }: { amount: string | Missing }) {
  if (amount === null || amount === undefined) return <NotRecorded />
  if (!MONEY_PATTERN.test(amount)) return <Unreadable what="Amount" />
  return <span className="tabular-nums">{formatMoney(amount)}</span>
}

/** A date in Indian time, such as 31 Dec 2026. */
export function DateText({ value, withTime = false }: { value: string | Missing; withTime?: boolean }) {
  if (value === null || value === undefined) return <NotRecorded />
  const text = formatDate(value, withTime)
  return text ? <time dateTime={value} className="whitespace-nowrap">{text}</time> : <Unreadable what="Date" />
}

export function Distance({ metres }: { metres: number | Missing }) {
  if (metres === null || metres === undefined) return <NotRecorded />
  if (!Number.isFinite(metres) || metres < 0) return <Unreadable what="Distance" />
  return <span className="whitespace-nowrap">{formatDistance(metres)}</span>
}
