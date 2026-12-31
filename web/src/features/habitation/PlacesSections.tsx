import type { z } from 'zod'
import { Link } from 'react-router'
import { describeError } from '../../api/errors'
import { AccessBadge } from '../../components/Badge'
import Value, { Distance } from '../../components/Value'
import { FACILITY_LABELS, FACILITY_TYPES, ROUTE_TYPES, type facilitiesSchema, type NearVillage, type Place, type RouteType, type Routes } from './model'
import { formatDistance } from '../../lib/format'
import { LongList } from '../../components/Section'
import { DistanceNote, DistanceText, FarWarning } from './parts'

interface RoutesResult { data: Routes | undefined; error: unknown; retry: () => void }
type Nearest = NonNullable<z.infer<typeof facilitiesSchema>[number]['nearest']>
const isRouteType = (type: string): type is RouteType => ROUTE_TYPES.some((known) => known === type)

export function Facilities({ facilities, routes, onShow }: { facilities: z.infer<typeof facilitiesSchema>; routes: RoutesResult; onShow: (place: Place) => void }) {
  const nearestOf = (type: (typeof FACILITY_TYPES)[number]) => facilities.find((facility) => facility.type === type)?.nearest ?? null
  const longest = Math.max(1, ...FACILITY_TYPES.map((type) => nearestOf(type)?.straightMetres ?? 0))
  return (
    <>
      <DistanceNote />
      {Boolean(routes.error) && !routes.data && <p role="alert" className="mb-2 text-sm">Road distances not loaded. {describeError(routes.error).title}. <button type="button" className="btn" onClick={routes.retry}>Retry</button></p>}
      <ul aria-label="Nearest facilities">
        {FACILITY_TYPES.map((type) => {
          const nearest = nearestOf(type)
          const label = FACILITY_LABELS[type]
          const place = nearest?.location ? { name: `${label}: ${nearest.name ?? 'Name not recorded'}`, location: nearest.location } : null
          return (
            <li key={type} className="break-inside-avoid border-b border-line py-2">
              <div className="flex items-center gap-3">
                <h3 className="w-28 shrink-0 font-medium">{label}</h3>
                {!nearest ? <span className="text-muted italic">None recorded</span> : (
                  <>
                    <span className="flex min-w-0 grow items-center gap-2">
                      {nearest.straightMetres !== null && <span aria-hidden="true" data-bar={type} className="h-3.5 min-w-0.5 rounded-r bg-brand" style={{ width: `${(nearest.straightMetres / longest) * 70}%` }} />}
                      <strong className="shrink-0 text-sm"><Distance metres={nearest.straightMetres} /></strong>
                    </span>
                    {place && <button type="button" className="btn" aria-label={`Show ${place.name} on the map`} onClick={() => onShow(place)}>Map</button>}
                  </>
                )}
              </div>
              {nearest && (
                <div className="text-sm">
                  <Value>{nearest.name}</Value> · Village: <Value>{nearest.village}</Value> · Condition: <Value>{nearest.condition}</Value>
                  {!isRouteType(type) && typeof nearest.roadMetres === 'number' && <> · By road: <Distance metres={nearest.roadMetres} /></>}
                  {isRouteType(type) && <ByRoad type={type} nearest={nearest} routes={routes} onShow={onShow} />}
                  <FarWarning {...nearest} />
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </>
  )
}

/** A road distance is shown only when the API confirms that the road lines join up all the way. */
function ByRoad({ type, nearest, routes: { data, error }, onShow }: { type: RouteType; nearest: Nearest; routes: RoutesResult; onShow: (place: Place) => void }) {
  if (!data) return <p>By road: {error ? 'not loaded' : 'loading…'}</p>
  const found = data.find((item) => item.type === type && item.facilityId === nearest.id)
  const route = found?.route ?? null
  if (!route) return <p>By road: <Value>{null}</Value></p>
  if (route.state === 'not_connected') return <p>By road: <strong>Road lines do not connect in the data</strong></p>
  const { roadMetres, startGapMetres, geometry } = route
  const { location } = nearest
  const label = FACILITY_LABELS[type]
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <p>By road: <strong><Distance metres={roadMetres} /></strong>. {startGapMetres === null
        ? <>From the village to the start of the road: <Value>{null}</Value></>
        : <>The road starts <Distance metres={startGapMetres} /> from the village, straight line.</>}</p>
      {location && <button type="button" className="btn" aria-label={`Show the road to ${label} on the map`} onClick={() => onShow({ name: `${label}: ${nearest.name ?? 'Name not recorded'}, ${formatDistance(roadMetres)} by road`, location, route: geometry })}>Show the road</button>}
    </div>
  )
}

export function Villages({ villages, linkTo }: { villages: readonly NearVillage[]; linkTo: (id: string) => string }) {
  if (villages.length === 0) return <p>None recorded</p>
  return (
    <>
      <DistanceNote />
      <LongList label="Nearest villages" items={villages} first={5} keyOf={(village) => village.id} render={(village) => (
        <>
          <div className="flex flex-wrap items-center gap-x-3"><Link className="py-1 font-medium" to={linkTo(village.id)}><Value>{village.name}</Value></Link><DistanceText {...village} /><AccessBadge access={village.access} /></div>
          <small className="text-muted"><Value>{village.gp}</Value> GP, <Value>{village.mandal}</Value> mandal</small>
          <FarWarning {...village} />
        </>
      )} />
    </>
  )
}
