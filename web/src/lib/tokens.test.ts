import { readFileSync } from 'node:fs'
import { expect, test } from 'vitest'

const css = readFileSync('src/index.css', 'utf8')
const colour = (name: string) => {
  const hex = new RegExp(`--color-${name}: (#[0-9a-f]{6})`).exec(css)?.[1]
  if (!hex) throw new Error(`No token ${name}`)
  return hex
}
function luminance(hex: string) {
  const [r = 0, g = 0, b = 0] = [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255).map((v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a: string, b: string) => {
  const [light = 0, dark = 0] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (light + 0.05) / (dark + 0.05)
}

test.each(['ink', 'muted', 'brand', 'in-progress', 'halted', 'not-started'])('%s passes AA for text', (name) => {
  expect(contrast(colour(name), colour('white'))).toBeGreaterThanOrEqual(4.5)
  expect(contrast(colour(name), colour('ground'))).toBeGreaterThanOrEqual(4.5)
})
test.each(['existing', 'other-road', 'suspected', 'field'])('%s passes AA for icons and lines', (name) => {
  expect(contrast(colour(name), colour('white'))).toBeGreaterThanOrEqual(3)
  expect(contrast(colour(name), colour('ground'))).toBeGreaterThanOrEqual(3)
})
