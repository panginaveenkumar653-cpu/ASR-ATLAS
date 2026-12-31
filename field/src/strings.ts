import { en, type Strings } from './strings/en'
import { reviewed, te } from './strings/te'

export type { Strings }
export type Language = 'en' | 'te'
/** The text in the chosen language. Read it while drawing (`t.back`), never keep a copy outside a component. */
export let t: Strings = en
export const chooseStrings = (language: Language) => { t = language === 'te' ? te : en }

/** Every text by its place, such as "report.save". */
export function places(value: unknown = te, at = ''): string[] {
  if (typeof value !== 'object' || value === null) return [at]
  return Object.entries(value).flatMap(([name, part]) => places(part, at ? `${at}.${name}` : name))
}
/** Telugu text that no fluent speaker has checked yet. */
export const needingReview = () => places().filter((place) => !reviewed.includes(place))
