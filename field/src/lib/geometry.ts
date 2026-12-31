import { z } from 'zod'

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]).rest(z.number())
const line = z.array(position).min(2)
export const geometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Point'), coordinates: position }),
  z.object({ type: z.literal('LineString'), coordinates: line }),
  z.object({ type: z.literal('MultiLineString'), coordinates: z.array(line).min(1) }),
])
export type Geometry = z.infer<typeof geometrySchema>
export interface Spot { latitude: number; longitude: number }

const EARTH_METRES = 6_371_008.8
const RADIANS = Math.PI / 180

/** Metres in a straight line to a building, or to the nearest part of a road. */
export function distanceMetres(from: Spot, geometry: Geometry): number {
  if (geometry.type === 'Point') return greatCircle(from, geometry.coordinates)
  const lines = geometry.type === 'LineString' ? [geometry.coordinates] : geometry.coordinates
  const narrow = Math.cos(from.latitude * RADIANS)
  let best: { far: number; at: readonly [number, number] } | null = null
  for (const points of lines) {
    for (let index = 1; index < points.length; index += 1) {
      const [a, b] = [points[index - 1], points[index]]
      if (!a || !b) continue
      // On a flat map around the phone. It finds the nearest place on the line; the distance to it is then measured on the globe.
      const [ax, ay, dx, dy] = [(a[0] - from.longitude) * narrow, a[1] - from.latitude, (b[0] - a[0]) * narrow, b[1] - a[1]]
      const length = dx * dx + dy * dy
      const part = length === 0 ? 0 : Math.min(1, Math.max(0, -(ax * dx + ay * dy) / length))
      const far = Math.hypot(ax + part * dx, ay + part * dy)
      if (!best || far < best.far) best = { far, at: [a[0] + part * (b[0] - a[0]), a[1] + part * (b[1] - a[1])] }
    }
  }
  return greatCircle(from, best?.at ?? [NaN, NaN])
}
function greatCircle({ latitude, longitude }: Spot, [x, y]: readonly [number, number, ...number[]]): number {
  const [dy, dx] = [(y - latitude) * RADIANS, (x - longitude) * RADIANS]
  const half = Math.sin(dy / 2) ** 2 + Math.cos(latitude * RADIANS) * Math.cos(y * RADIANS) * Math.sin(dx / 2) ** 2
  return 2 * EARTH_METRES * Math.asin(Math.min(1, Math.sqrt(half)))
}
