import type { Geometry } from '../features/atlas/model'

interface Spot { latitude: number; longitude: number }

/** The point of a road line that is nearest to a tap. null for a shape that is not a line. */
export function snapToLine(geometry: Geometry, { latitude, longitude }: Spot): Spot | null {
  if (geometry.type === 'Point') return null
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  const narrow = Math.cos((latitude * Math.PI) / 180) // a degree of longitude is shorter than one of latitude
  let best: { spot: Spot; far: number } | null = null
  for (const line of lines) {
    for (let index = 1; index < line.length; index += 1) {
      const [from, to] = [line[index - 1], line[index]]
      if (!from || !to) continue
      const [dx, dy] = [(to[0] - from[0]) * narrow, to[1] - from[1]]
      const [px, py] = [(longitude - from[0]) * narrow, latitude - from[1]]
      const length = dx * dx + dy * dy
      const part = length === 0 ? 0 : Math.min(1, Math.max(0, (px * dx + py * dy) / length))
      const far = (px - part * dx) ** 2 + (py - part * dy) ** 2
      if (!best || far < best.far) best = { far, spot: { longitude: from[0] + part * (to[0] - from[0]), latitude: from[1] + part * (to[1] - from[1]) } }
    }
  }
  return best?.spot ?? null
}
