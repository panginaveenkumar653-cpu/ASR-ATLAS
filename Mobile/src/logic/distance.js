const EARTH_RADIUS = 6371000
const RADIANS = Math.PI / 180

// Metres from the phone to a line piece, on a flat map centred on the phone.
// Accurate enough here because works are a few kilometres away at most.
function toSegment([ax, ay], [bx, by]) {
  const dx = bx - ax
  const dy = by - ay
  const length = dx * dx + dy * dy
  const along = length === 0 ? 0 : Math.max(0, Math.min(1, -(ax * dx + ay * dy) / length))
  return Math.hypot(ax + along * dx, ay + along * dy)
}

// Distance to the building point, or to the nearest part of the road.
export function distanceMetres(location, geometry) {
  if (!location || !geometry) return null
  const flat = ([longitude, latitude]) => [
    (longitude - location.longitude) * RADIANS * EARTH_RADIUS * Math.cos(location.latitude * RADIANS),
    (latitude - location.latitude) * RADIANS * EARTH_RADIUS,
  ]
  if (geometry.type === 'Point') return Math.hypot(...flat(geometry.coordinates))
  const lines = { LineString: [geometry.coordinates], MultiLineString: geometry.coordinates }[geometry.type]
  if (!lines) return null
  let nearest = Infinity
  for (const line of lines) {
    const points = line.map(flat)
    for (let i = 1; i < points.length; i += 1) nearest = Math.min(nearest, toSegment(points[i - 1], points[i]))
  }
  return Number.isFinite(nearest) ? nearest : null
}

// A flag for the reviewer. It never stops the engineer from saving.
// GPS error is allowed for. The limit comes from the server, not from a guess here.
export function distanceFlag(metres, accuracyMetres, limitMetres) {
  if (metres === null || !Number.isFinite(limitMetres)) return 'not_checked'
  return metres - (accuracyMetres ?? 0) > limitMetres ? 'far' : 'near'
}
