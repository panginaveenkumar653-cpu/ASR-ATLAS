import type { Quality } from './model'

/** First guesses for a picture of 640 pixels. They only warn, never block. Adjust them with real site photos: each record keeps the measured values. */
export const DARK = 45
export const BRIGHT = 215
export const SHARP = 50

export interface Pixels { buffer: ArrayBuffer; width: number; height: number; pixelFormat: string }
const PLACES: Record<string, readonly [r: number, g: number, b: number, size: number]> = {
  RGBA: [0, 1, 2, 4], RGBX: [0, 1, 2, 4], BGRA: [2, 1, 0, 4], BGRX: [2, 1, 0, 4], ARGB: [1, 2, 3, 4], XRGB: [1, 2, 3, 4], ABGR: [3, 2, 1, 4], XBGR: [3, 2, 1, 4], RGB: [0, 1, 2, 3], BGR: [2, 1, 0, 3],
}

/** Light: the average brightness, 0 to 255. Sharpness: how strongly neighbouring pixels differ (variance of the Laplacian). */
export function measure({ buffer, width, height, pixelFormat }: Pixels): Quality | null {
  const places = PLACES[pixelFormat]
  if (!places || width < 3 || height < 3) return null
  const [r, g, b, size] = places
  const bytes = new Uint8Array(buffer)
  const row = Math.floor(bytes.length / height) // rows can have padding
  if (row < width * size) return null
  const gray = new Float32Array(width * height)
  let light = 0
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const at = y * row + x * size
      const value = 0.299 * (bytes[at + r] ?? 0) + 0.587 * (bytes[at + g] ?? 0) + 0.114 * (bytes[at + b] ?? 0)
      gray[y * width + x] = value
      light += value
    }
  }
  let [sum, squares] = [0, 0]
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = y * width + x
      const edge = 4 * (gray[at] ?? 0) - (gray[at - 1] ?? 0) - (gray[at + 1] ?? 0) - (gray[at - width] ?? 0) - (gray[at + width] ?? 0)
      sum += edge
      squares += edge * edge
    }
  }
  const count = (width - 2) * (height - 2)
  const [brightness, sharpness] = [light / gray.length, squares / count - (sum / count) ** 2]
  return { brightness, sharpness, warnings: [...(sharpness < SHARP ? ['blurry' as const] : []), ...(brightness < DARK ? ['dark' as const] : brightness > BRIGHT ? ['bright' as const] : [])] }
}
