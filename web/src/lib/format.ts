// Plain functions that turn API values into text. null means the value is not recorded.

// Money stays text from start to end, so no paisa is lost to rounding.
export const MONEY_PATTERN = /^-?\d+(\.\d+)?$/

export function formatMoney(amount: string): string {
  if (!MONEY_PATTERN.test(amount)) throw new Error('Money must be a decimal string')
  const negative = amount.startsWith('-')
  const [whole = '0', part = ''] = amount.replace('-', '').split('.')
  const digits = whole.replace(/^0+(?=\d)/, '')
  // Indian grouping: the last three digits, then pairs. 1250000 becomes 12,50,000.
  const grouped = digits.replace(/(\d)(?=(\d\d)+\d$)/g, '$1,')
  const paise = part.replace(/0+$/, '')
  const isZero = digits === '0' && paise === ''
  return `${negative && !isZero ? '-' : ''}₹${grouped}${paise && `.${paise.padEnd(2, '0')}`}`
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/

// Accepts "2026-12-31" or a time with a zone. Without a zone the day would be a guess, so it is refused.
export function parseDate(value: string): Date | null {
  if (!DATE_ONLY.test(value) && !DATE_TIME.test(value)) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  if (DATE_ONLY.test(value) && !date.toISOString().startsWith(value)) return null // such as 31 February
  return date
}

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', hour12: true,
})

export function formatDate(value: string, withTime = false): string | null {
  const date = parseDate(value)
  if (!date) return null
  const get = Object.fromEntries(parts.formatToParts(date).map((part) => [part.type, part.value]))
  const day = `${get.day} ${get.month} ${get.year}`
  // A date without a time has no time to show.
  return withTime && !DATE_ONLY.test(value) ? `${day}, ${get.hour}:${get.minute} ${get.dayPeriod?.toLowerCase()}` : day
}

const weekday = new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Kolkata', weekday: 'short' })
/** Such as "Thu, 24 Dec 2026". */
export function formatDay(value: string): string | null {
  const date = parseDate(value)
  return date && `${weekday.format(date)}, ${formatDate(value)}`
}

// Metres below 1 km, else kilometres. Rounds first, so 999.7 m becomes 1 km and never "1000 m".
export function formatDistance(metres: number): string {
  const rounded = Math.round(metres)
  if (rounded < 1000) return `${rounded} m`
  return `${(metres / 1000).toLocaleString('en-IN', { maximumFractionDigits: 1 })} km`
}

export const formatNumber = (value: number) => value.toLocaleString('en-IN')
