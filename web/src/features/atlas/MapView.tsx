import { AttributionControl, Map as MapLibreMap, NavigationControl, Popup, ScaleControl, setWorkerUrl, type GeoJSONSource } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { useEffect, useRef, useState } from 'react'
import { addBaseMap } from './baseMap'
import { CLUSTER_LAYERS, DAMAGE_LAYERS, drawMissingIcons, FIRST_LAYER, mapLayers, mapSources, RECORD_LAYERS } from './mapLook'
import { circleOutline, type Circle } from './circle'
import { allowTurning, startTerrain, stopTerrain } from './terrain'
import { boundsOf, boundsOfPoints, positionsOf, keyOf, LAYERS, titleText, type AtlasFeature, type AtlasMapData, type Geometry, type Layer } from './model'

setWorkerUrl(workerUrl) // MapLibre 6 needs this once when used with Vite

export type LayerData = Record<Layer, AtlasMapData | null>

/** A damaged stretch, or one end of it. It is never part of a count. */
export interface DamageMark { id: string; label: string; geometry: Geometry }

interface MapViewProps {
  data: LayerData
  layers: readonly Layer[]
  features: ReadonlyMap<string, AtlasFeature>
  selected: AtlasFeature | null
  /** Changes when the filter changes. The map then moves to show all of its records, once they are loaded. */
  fitKey: string
  isComplete: boolean
  /** The chosen distance around a village. */
  circle?: Circle | null
  /** One facility or photo, shown with its name. A `route` is drawn as the way to it. With `near`, the map moves close enough to show both. */
  place?: { name: string; location: Circle['centre']; near?: Circle['centre'] | null; keepView?: boolean; route?: Geometry } | null
  damage?: readonly DamageMark[]
  /** Present while a point is being placed: by a tap, or at the middle of the map for the keyboard. */
  onPlace?: ((location: Circle['centre']) => void) | undefined
  /** Shows the 3D terrain button. */
  has3D?: boolean
  /** What lies over the map: a sheet or legend, only a sheet, or nothing. */
  freeSpace: 'besideLegend' | 'aboveSheet' | 'all'
  /** Receives a function that takes a picture of the map, for printing. */
  capture?: { current: (() => string | null) | null }
  /** Keys of the records at the tap, such as "roads:R1" or "damage:D1". */
  onPick: (keys: string[]) => void
  onProblem: (message: string | null) => void
}

const isPhone = () => window.innerWidth < 1024
const NO_DAMAGE: readonly DamageMark[] = []
const EMPTY: AtlasMapData = { type: 'FeatureCollection', features: [] }

/** MapLibre draws every record. React only hands the data over, and makes no element per record. */
export default function MapView({ data, layers, features, selected, fitKey, isComplete, circle = null, place = null, damage = NO_DAMAGE, onPlace, has3D = false, freeSpace, capture, onPick, onProblem }: MapViewProps) {
  const box = useRef<HTMLDivElement>(null)
  const [map, setMap] = useState<MapLibreMap | null>(null)
  const latest = useRef({ features, damage, onPlace, onPick, onProblem })
  useEffect(() => { latest.current = { features, damage, onPlace, onPick, onProblem } })

  useEffect(() => {
    if (!box.current) return undefined
    const stop = new AbortController()
    let instance: MapLibreMap
    try {
      instance = new MapLibreMap({
        container: box.current,
        style: { version: 8, sources: mapSources(), layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef2ef' } }, ...mapLayers()] },
        attributionControl: false,
        dragRotate: false,
        pitchWithRotate: false,
        renderWorldCopies: false,
        fadeDuration: 0,
        locale: { 'Map.Title': 'Map. The list has the same records.' }, // the name screen readers hear
        pixelRatio: Math.min(window.devicePixelRatio, 2), // very sharp phone screens would draw slowly
      })
    } catch {
      latest.current.onProblem('This device cannot draw the map. The list has the same records.')
      return undefined
    }
    allowTurning(instance, false)
    instance.addControl(new AttributionControl({ compact: false }), 'bottom-right')
    instance.addControl(new NavigationControl({ showCompass: false }), 'top-right')
    instance.addControl(new ScaleControl(), 'bottom-left')
    drawMissingIcons(instance)
    instance.on('load', () => {
      setMap(instance)
      void addBaseMap(instance, FIRST_LAYER, stop.signal).then((problem) => { if (!stop.signal.aborted) latest.current.onProblem(problem) })
    })
    // Tiles may fail one by one. The records stay on the map.
    instance.on('error', (event) => {
      const source = 'sourceId' in event ? String(event.sourceId) : ''
      if (source.startsWith('base-')) latest.current.onProblem('Part of the base map did not load. Records and the list still work.')
    })
    addPointer(instance, latest)
    return () => { stop.abort(); setMap(null); instance.remove() }
  }, [])

  useEffect(() => {
    if (!map) return
    for (const layer of LAYERS) map.getSource<GeoJSONSource>(layer)?.setData(data[layer] ?? EMPTY)
  }, [map, data])

  useEffect(() => {
    if (!map) return
    for (const id of [...RECORD_LAYERS, ...CLUSTER_LAYERS, 'roads-edge']) {
      const isOn = layers.some((layer) => id.startsWith(layer))
      map.setLayoutProperty(id, 'visibility', isOn ? 'visible' : 'none')
    }
  }, [map, layers])

  useEffect(() => {
    if (map) map.getSource<GeoJSONSource>('selected')?.setData({ type: 'FeatureCollection', features: selected ? [selected] : [] })
  }, [map, selected])

  useEffect(() => {
    if (!map) return
    const area = circle ? [{ type: 'Feature' as const, properties: {}, geometry: { type: 'Polygon' as const, coordinates: [circleOutline(circle)] } }] : []
    map.getSource<GeoJSONSource>('circle')?.setData({ type: 'FeatureCollection', features: area })
  }, [map, circle])

  useEffect(() => {
    map?.getSource<GeoJSONSource>('damage')?.setData({ type: 'FeatureCollection', features: damage.map(({ id, geometry }) => ({ type: 'Feature', properties: { id }, geometry })) })
  }, [map, damage])

  useEffect(() => {
    if (!map) return undefined
    const source = map.getSource<GeoJSONSource>('place')
    map.getSource<GeoJSONSource>('route')?.setData(place?.route ? { type: 'Feature', properties: {}, geometry: place.route } : EMPTY)
    if (!place) { source?.setData(EMPTY); return undefined }
    const at: [number, number] = [place.location.longitude, place.location.latitude]
    source?.setData({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: at } })
    const label = new Popup({ closeButton: false, closeOnClick: false, offset: 16, maxWidth: '16rem' }).setLngLat(at).setText(place.name).addTo(map)
    return () => { label.remove() }
  }, [map, place])

  useEffect(() => {
    if (!map || !capture) return undefined
    // redraw() draws at once, so the picture is taken before the browser clears the canvas.
    capture.current = () => {
      if (map.getContainer().clientWidth === 0) return null // hidden, as on paper: the picture would be cut off
      try { map.redraw(); return map.getCanvas().toDataURL('image/png') } catch { return null }
    }
    return () => { capture.current = null }
  }, [map, capture])

  // Move the map only when its subject changes: a place, a record, the circle, or a new filter.
  const shown = useRef<{ filter: string | null; subject: string }>({ filter: null, subject: '' })
  useEffect(() => {
    if (!map) return
    const isCentre = selected?.geometry.type === 'Point' && circle && selected.geometry.coordinates[0] === circle.centre.longitude && selected.geometry.coordinates[1] === circle.centre.latitude
    let subject = ''
    let bounds: ReturnType<typeof boundsOf> = null
    if (place) {
      subject = `place:${place.route ? 'route,' : ''}${place.name},${place.location.longitude},${place.location.latitude}`
      const spots = [place.location, ...(place.near ? [place.near] : []), ...(circle ? [circle.centre] : [])]
      bounds = boundsOfPoints([...spots.map(({ longitude, latitude }): [number, number] => [longitude, latitude]), ...(place.route ? positionsOf(place.route) : [])])
    } else if (selected && !isCentre) {
      subject = keyOf(selected.properties)
      bounds = boundsOf([selected])
    } else if (circle) {
      subject = `circle:${circle.centre.longitude},${circle.centre.latitude},${circle.km}`
      bounds = boundsOfPoints(circleOutline(circle))
    }
    const isNewSubject = subject !== '' && subject !== shown.current.subject
    const isNewFilter = subject === '' && isComplete && shown.current.filter !== fitKey
    shown.current.subject = subject
    if ((!isNewSubject && !isNewFilter) || place?.keepView) return
    shown.current.filter = fitKey
    bounds ??= boundsOf([...features.values()])
    if (!bounds) return
    // Keep clear of what lies over the map.
    const { clientHeight } = map.getContainer()
    const padding = { top: 30, right: 50, left: freeSpace === 'besideLegend' && !isPhone() ? 290 : 30, bottom: freeSpace !== 'all' && isPhone() ? clientHeight / 2 : 45 }
    map.resize() // the record panel may have just made the map narrower
    map.fitBounds(bounds, { padding, maxZoom: place?.near ? 17 : 15, duration: 600 })
  }, [map, selected, circle, place, features, fitKey, isComplete, freeSpace])

  const placeAtMiddle = () => { const middle = map?.getCenter(); if (middle) onPlace?.({ latitude: middle.lat, longitude: middle.lng }) }
  return (
    <div className="relative h-full w-full">
      <div ref={box} className={`h-full w-full ${onPlace ? '[&_canvas]:cursor-crosshair' : ''}`} />
      {onPlace && (
        <>
          <span aria-hidden="true" className="pointer-events-none absolute top-1/2 left-1/2 -translate-1/2 text-2xl leading-none">+</span>
          <button type="button" className="btn absolute top-2 left-2 z-1" disabled={!map} onClick={placeAtMiddle}>Use the middle of the map (+)</button>
        </>
      )}
      {has3D && map && <TerrainButton map={map} onProblem={onProblem} />}
    </div>
  )
}

/** Off at first. The chosen record and the middle of the map stay as they are. */
function TerrainButton({ map, onProblem }: { map: MapLibreMap; onProblem: (message: string | null) => void }) {
  const [state, setState] = useState<'off' | 'starting' | 'on'>('off')
  const running = useRef<AbortController | null>(null)
  useEffect(() => () => running.current?.abort(), [map])

  const turnOff = (problem: string | null) => {
    running.current?.abort()
    running.current = null
    allowTurning(map, false)
    try { stopTerrain(map) } catch { /* a lost drawing surface: MapLibre draws the flat map again by itself */ }
    setState('off')
    if (problem) onProblem(problem)
  }
  const turnOn = async () => {
    const stop = new AbortController()
    running.current = stop
    setState('starting')
    const problem = await startTerrain(map, { signal: stop.signal, onBroken: turnOff, onGap: onProblem })
    if (stop.signal.aborted) return
    if (problem) { turnOff(problem); return }
    allowTurning(map, true)
    setState('on')
  }
  const turn = (degrees: number) => map.easeTo({ center: map.getCenter(), bearing: map.getBearing() + degrees, duration: 500 })
  return (
    <div role="group" aria-label="3D terrain" className="absolute top-20 right-2.5 z-1 grid justify-items-end gap-1 print:hidden">
      <button type="button" className={state === 'off' ? 'btn' : 'btn-primary'} aria-pressed={state !== 'off'} onClick={() => { if (state === 'off') void turnOn(); else turnOff(null) }}>3D terrain</button>
      <span role="status" className={state === 'starting' ? 'rounded border border-line bg-white px-2 py-1 text-sm' : 'sr-only'}>{state === 'starting' ? 'Loading the hills…' : state === 'on' ? '3D terrain is on' : ''}</span>
      {state === 'on' && (
        <span className="flex gap-1">
          <button type="button" className="btn min-w-11" aria-label="Turn the map left" onClick={() => turn(-45)}><span aria-hidden="true">↺</span></button>
          <button type="button" className="btn min-w-11" aria-label="Turn the map right" onClick={() => turn(45)}><span aria-hidden="true">↻</span></button>
        </span>
      )}
    </div>
  )
}

type Latest = { readonly current: Pick<MapViewProps, 'onPick' | 'onPlace' | 'features'> & { damage: readonly DamageMark[] } }

function addPointer(map: MapLibreMap, latest: Latest) {
  const keysAt = (point: { x: number; y: number }, reach: number): string[] => {
    const found = map.queryRenderedFeatures([[point.x - reach, point.y - reach], [point.x + reach, point.y + reach]], { layers: [...DAMAGE_LAYERS, ...RECORD_LAYERS] })
    return [...new Set(found.map(({ source, properties }) => `${source}:${String(properties.id)}`))]
  }

  map.on('click', async ({ point, lngLat }) => {
    if (latest.current.onPlace) { latest.current.onPlace({ latitude: lngLat.lat, longitude: lngLat.lng }); return }
    const [cluster] = map.queryRenderedFeatures([[point.x - 4, point.y - 4], [point.x + 4, point.y + 4]], { layers: CLUSTER_LAYERS })
    if (cluster && cluster.geometry.type === 'Point') {
      const [longitude = 0, latitude = 0] = cluster.geometry.coordinates
      const zoom = await map.getSource<GeoJSONSource>(cluster.source)?.getClusterExpansionZoom(Number(cluster.properties.cluster_id))
      map.easeTo({ center: [longitude, latitude], zoom: zoom ?? map.getZoom() + 2 })
      return
    }
    latest.current.onPick(keysAt(point, isPhone() ? 12 : 6)) // a finger needs more room than a mouse
  })

  if (!window.matchMedia('(hover: hover)').matches) return
  const popup = new Popup({ closeButton: false, closeOnClick: false, offset: 12, maxWidth: '18rem' })
  map.on('mousemove', ({ point, lngLat }) => {
    if (latest.current.onPlace) { popup.remove(); return }
    const [key, ...others] = keysAt(point, 3)
    const feature = key && latest.current.features.get(key)
    const text = feature ? titleText(feature.properties) : latest.current.damage.find(({ id }) => key === `damage:${id}`)?.label
    map.getCanvas().style.cursor = text ? 'pointer' : ''
    if (!text) { popup.remove(); return }
    // setText, never setHTML: names are data.
    popup.setLngLat(lngLat).setText(text + (others.length ? ` (and ${others.length} more here)` : '')).addTo(map)
  })
  map.on('mouseout', () => popup.remove())
}
