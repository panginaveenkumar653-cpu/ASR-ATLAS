import { t } from '../strings'

const INDIA_MS = 5.5 * 3_600_000 // India has one time zone and no summer time
const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/
const WITH_ZONE = /T.*(Z|[+-]\d{2}:?\d{2})$/

/** The moment, moved so that its UTC parts are the Indian ones. null if it is missing or has no time zone. */
function inIndia(value: string | null): Date | null {
  if (!value || (!DATE_ONLY.test(value) && !WITH_ZONE.test(value))) return null
  const time = Date.parse(value)
  return Number.isNaN(time) ? null : new Date(DATE_ONLY.test(value) ? time : time + INDIA_MS)
}
export function dayText(value: string | null): string {
  const date = inIndia(value)
  return date ? `${date.getUTCDate()} ${t.months[date.getUTCMonth()]} ${date.getUTCFullYear()}` : t.notRecorded
}
export function timeText(value: string | null): string {
  const date = inIndia(value)
  if (!date) return t.notRecorded
  return t.time(dayText(value), date.getUTCHours(), String(date.getUTCMinutes()).padStart(2, '0'))
}
/** Such as "2026-12-31". */
export const indianDay = (now: Date) => new Date(now.getTime() + INDIA_MS).toISOString().slice(0, 10)
export const valueText = (value: string | null) => (value?.trim() ? value : t.notRecorded)

export function distanceText(metres: number | null): string {
  if (metres === null || !Number.isFinite(metres)) return t.notRecorded
  const rounded = Math.round(metres)
  return rounded < 1000 ? t.metres(String(rounded)) : t.kilometres((metres / 1000).toFixed(1).replace(/\.0$/, ''))
}

/** Such as ("2026-12-31", 1) → "2027-01-01". */
export const addDays = (day: string, days: number) => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10)
export const numberText = (value: number | null) => (value === null ? t.notRecorded : String(value))
/** "1250000.50" → "₹ 12,50,000.50". Works on the text, so no paisa is lost. */
export function rupeesText(value: string): string {
  const [whole = '', part] = value.split('.')
  return `₹ ${whole.replace(/(\d)(?=(\d\d)+\d$)/g, '$1,')}${part ? `.${part}` : ''}`
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'
/** A picture from the database, in the form that <Image> can show. It never becomes a file on the phone. */
export function pictureUri(bytes: Uint8Array): string {
  const parts: string[] = []
  for (let index = 0; index < bytes.length; index += 3) {
    const [a = 0, b, c] = [bytes[index], bytes[index + 1], bytes[index + 2]]
    const whole = (a << 16) | ((b ?? 0) << 8) | (c ?? 0)
    parts.push(`${LETTERS[whole >> 18]}${LETTERS[(whole >> 12) & 63]}${b === undefined ? '=' : LETTERS[(whole >> 6) & 63]}${c === undefined ? '=' : LETTERS[whole & 63]}`)
  }
  const kind = bytes[0] === 0x89 ? 'png' : bytes[0] === 0x52 ? 'webp' : 'jpeg'
  return `data:image/${kind};base64,${parts.join('')}`
}
