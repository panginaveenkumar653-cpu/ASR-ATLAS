import { MONEY_PATTERN } from './format'

// Exact sums on the API's decimal text. A float would lose paise.
const placesOf = (amount: string) => amount.split('.')[1]?.length ?? 0

/** Adds the first list and takes away the second. Returns decimal text. */
export function sumMoney(plus: readonly string[], minus: readonly string[] = []): string {
  const all = [...plus, ...minus]
  if (!all.every((amount) => MONEY_PATTERN.test(amount))) throw new Error('Money must be a decimal string')
  const places = Math.max(2, ...all.map(placesOf))
  const units = (amount: string) => BigInt(amount.replace('.', '') + '0'.repeat(places - placesOf(amount)))
  const add = (amounts: readonly string[]) => amounts.reduce((total, amount) => total + units(amount), 0n)
  const total = add(plus) - add(minus)
  const digits = String(total < 0n ? -total : total).padStart(places + 1, '0')
  return `${total < 0n ? '-' : ''}${digits.slice(0, -places)}.${digits.slice(-places)}`
}

export const isZero = (amount: string) => /^-?0+(\.0+)?$/.test(amount)
