const EARTH_METRES = 6_371_008.8
const radians = (degrees: number) => (degrees * Math.PI) / 180
const degrees = (value: number) => (value * 180) / Math.PI

export interface Circle { centre: { latitude: number; longitude: number }; km: number }

/** The outline of a true circle on the ground, as [longitude, latitude] points. */
export function circleOutline({ centre, km }: Circle, steps = 72): [number, number][] {
  const angle = (km * 1000) / EARTH_METRES
  const latitude = radians(centre.latitude)
  return Array.from({ length: steps + 1 }, (_, step) => {
    const bearing = (2 * Math.PI * (step % steps)) / steps
    const y = Math.asin(Math.sin(latitude) * Math.cos(angle) + Math.cos(latitude) * Math.sin(angle) * Math.cos(bearing))
    const x = radians(centre.longitude) + Math.atan2(Math.sin(bearing) * Math.sin(angle) * Math.cos(latitude), Math.cos(angle) - Math.sin(latitude) * Math.sin(y))
    return [degrees(x), degrees(y)]
  })
}
