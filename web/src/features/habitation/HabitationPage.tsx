import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { Link, useNavigate, useParams } from 'react-router'
import { useIsFetching } from '@tanstack/react-query'
import { useConfig } from '../../api/config'
import { Skeleton } from '../../components/States'
import Value, { DateText } from '../../components/Value'
import { formatDistance } from '../../lib/format'
import { useUrlState } from '../../lib/useUrlState'
import Chooser from '../atlas/Chooser'
import type { LayerData } from '../atlas/MapView'
import { keyOf, LAYERS, type AtlasFeature, type AtlasRecord } from '../atlas/model'
import HabitationDashboard from './HabitationDashboard'
import { readKm, readPart, villagesSchema, type Habitation, type Km, type Location, type Nearby, type Place } from './model'
import { useHabitation, useNearby } from './queries'

const MapView = lazy(() => import('../atlas/MapView'))

export default function HabitationPage() {
  const { id = '' } = useParams()
  return <VillagePage key={id} id={id} />
}

function VillagePage({ id }: { id: string }) {
  const navigate = useNavigate()
  const [params, setParams] = useUrlState()
  const km = readKm(params)
  const habitation = useHabitation(id).data
  const nearby = useNearby(id, km).data
  const isLoading = useIsFetching() > 0
  const { data, features } = useMemo(() => mapFeatures(habitation, nearby), [habitation, nearby])
  const [selectedKey, setSelectedKey] = useState<string | null>(null)
  const [place, setPlace] = useState<Place | null>(null)
  const [choices, setChoices] = useState<AtlasRecord[]>([])
  const [mapProblem, setMapProblem] = useState<string | null>(null)
  const mapBox = useRef<HTMLDivElement>(null)
  const capture = useRef<(() => string | null) | null>(null)
  const { printedAt, image, print, forgetImage } = usePrint(capture)
  const location = habitation?.location ?? null
  const circle = useMemo(() => location && { centre: location, km }, [location, km])

  function setKm(next: Km) {
    setSelectedKey(null)
    setPlace(null)
    setChoices([])
    forgetImage() // it shows the old circle
    const after = new URLSearchParams(params)
    after.set('km', String(next))
    setParams(after)
  }
  // The map is above the text on a phone, so bring it into view.
  const showMap = () => mapBox.current?.scrollIntoView?.({ block: 'nearest' })
  const linkToVillage = useCallback((other: string) => `/habitations/${encodeURIComponent(other)}?km=${km}`, [km])
  const choose = useCallback((key: string) => {
    setChoices([])
    setPlace(null)
    if (!key.startsWith('habitations:')) { setSelectedKey(key); return }
    const other = key.slice('habitations:'.length)
    if (other !== id) void navigate(linkToVillage(other))
  }, [id, navigate, linkToVillage])
  const onPick = useCallback((keys: string[]) => {
    const [only] = keys
    if (keys.length === 1 && only) choose(only)
    else setChoices(keys.flatMap((key) => features.get(key)?.properties ?? []))
  }, [choose, features])

  const name = habitation?.name ?? id
  return (
    <>
      <title>{`${name} · ASR ATLAS`}</title>
      <div className="gap-6 lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)] print:block">
        <div ref={mapBox} className="relative mb-4 h-80 scroll-mt-2 overflow-hidden rounded border border-line lg:sticky lg:top-4 lg:h-[calc(100dvh-2rem)] print:hidden">
          {habitation && !location ? <p className="p-4">This village has no recorded location, so it cannot be shown on a map.</p> : (
            <Suspense fallback={<div className="p-4"><Skeleton label="Loading map" /></div>}>
              <MapView data={data} layers={LAYERS} features={features} selected={(features.get(selectedKey ?? `habitations:${id}`)) ?? null} circle={circle} place={place}
                fitKey={id} isComplete={false} has3D freeSpace="all" capture={capture} onPick={onPick} onProblem={setMapProblem} />
            </Suspense>
          )}
          <div className="pointer-events-none absolute top-2 right-32 left-2 z-1 grid justify-items-start gap-2 *:pointer-events-auto">
            {mapProblem && <p role="status" className="rounded border border-suspected bg-white py-1 pl-3 text-sm">{mapProblem}<button type="button" className="min-h-11 px-3 font-medium underline" onClick={() => setMapProblem(null)}>Hide</button></p>}
            {choices.length > 1 && <Chooser records={choices} onChoose={choose} onClose={() => setChoices([])} />}
          </div>
        </div>

        <div className="min-w-0">
          <PrintHeader printedAt={printedAt} image={image} name={name} location={location} km={km} />
          <HabitationDashboard id={id} km={km} onKm={setKm} heading="h1" selectedKey={selectedKey} linkToVillage={linkToVillage}
            onShowWork={(item) => { choose(keyOf(item)); showMap() }} onShowPlace={(next) => { setSelectedKey(null); setPlace(next); showMap() }}
            actions={<>
              <Link className="btn" to={`/?selected=${encodeURIComponent(`habitations:${id}`)}&km=${km}`}>Show in atlas</Link>
              <button type="button" className="btn" disabled={isLoading} onClick={print}>{isLoading ? 'Loading…' : 'Export as PDF'}</button>
            </>} />
        </div>
      </div>
    </>
  )
}

/** Takes a picture of the map just before printing, also when the user prints with Ctrl+P. */
function usePrint(capture: { readonly current: (() => string | null) | null }) {
  const [printedAt, setPrintedAt] = useState<string | null>(null)
  const [image, setImage] = useState<string | null>(null)
  const prepare = useCallback(() => {
    const picture = capture.current?.() ?? null
    flushSync(() => { setImage((old) => picture ?? old); setPrintedAt(new Date().toISOString()) })
    return picture
  }, [capture])
  useEffect(() => {
    window.addEventListener('beforeprint', prepare)
    return () => window.removeEventListener('beforeprint', prepare)
  }, [prepare])
  const print = async () => {
    const picture = prepare()
    if (picture) { const ready = new Image(); ready.src = picture; await ready.decode().catch(() => {}) }
    window.print()
  }
  return { printedAt, image, print: () => void print(), forgetImage: () => setImage(null) }
}

/** Seen only on paper. */
function PrintHeader({ printedAt, image, name, location, km }: { printedAt: string | null; image: string | null; name: string; location: Location | null; km: Km }) {
  const { data } = useConfig()
  return (
    <div className="hidden print:block">
      <p className="mb-3 border-b border-ink pb-2 text-sm">
        <strong>ASR ATLAS, ITDA Paderu</strong> · Data release: <Value>{data?.releaseVersion}</Value> · Data cut-off: <DateText value={data?.cutOffDate} /> · Printed: <DateText value={printedAt} withTime />
      </p>
      {image && <img src={image} alt={`Map around ${name}`} className="mx-auto mb-2 max-h-[95mm] max-w-full break-inside-avoid border border-line" />}
      <p className="mb-4 text-sm">
        {image ? 'Map' : 'The map picture is not available. Map area'}: {location ? `${name} at ${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}, with a circle of ${formatDistance(km * 1000)}.` : 'the location of this village is not recorded.'}
      </p>
    </div>
  )
}

/** The village, the nearest villages, and the works in the circle, in the form the map needs. */
function mapFeatures(habitation: Habitation | undefined, nearby: Nearby | undefined): { data: LayerData; features: ReadonlyMap<string, AtlasFeature> } {
  const villages = habitation ? [habitation, ...(readPart(villagesSchema, habitation.nearestVillages).data ?? [])] : []
  const toPoint = ({ id, name, gp, mandal, access, location }: (typeof villages)[number]): AtlasFeature[] => (location ? [{
    type: 'Feature', geometry: { type: 'Point', coordinates: [location.longitude, location.latitude] },
    properties: { layer: 'habitations', id, name, gp, mandal, access, type: null, villages: null, status: null, sourceStatus: null, workId: null },
  }] : [])
  const all: AtlasFeature[] = [
    ...villages.flatMap(toPoint),
    ...(nearby?.items ?? []).flatMap(({ geometry, layer, id, name, type, villages: served, gp, mandal, status, sourceStatus, access, workId }): AtlasFeature[] =>
      (geometry ? [{ type: 'Feature', geometry, properties: { layer, id, name, type, villages: served, gp, mandal, status, sourceStatus, access, workId } }] : [])),
  ]
  const features = new Map(all.map((feature) => [keyOf(feature.properties), feature]))
  const only = (layer: AtlasRecord['layer']) => ({ type: 'FeatureCollection' as const, features: [...features.values()].filter(({ properties }) => properties.layer === layer) })
  return { features, data: { habitations: only('habitations'), roads: only('roads'), structures: only('structures') } }
}
