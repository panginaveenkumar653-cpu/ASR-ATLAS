import { useEffect, useRef } from 'react'
import { Map, NavigationControl, ScaleControl, setWorkerUrl } from 'maplibre-gl'
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'
import 'maplibre-gl/dist/maplibre-gl.css'
import { addIcons, CLUSTER_LAYERS, LAYERS_TO_CLICK, mapStyle } from './mapStyle.js'

setWorkerUrl(workerUrl) // MapLibre 6 needs this once when used with Vite.

const KINDS = ['road', 'structure', 'habitation']

// The visible box, rounded outwards so records on the edge are included.
function readView(map) {
  const box = map.getBounds()
  const down = (value) => Math.floor(value * 1e4) / 1e4
  const up = (value) => Math.ceil(value * 1e4) / 1e4
  return {
    bbox: [
      Math.max(-180, down(box.getWest())), Math.max(-90, down(box.getSouth())),
      Math.min(180, up(box.getEast())), Math.min(90, up(box.getNorth())),
    ],
    zoom: Math.floor(map.getZoom()),
  }
}

// `bounds` comes from the server and `focus` from a village's own point, so the
// starting position is never a guessed coordinate.
export default function MapView({ features, startBounds, bounds, focus, onViewChange, onSelect, onProblem }) {
  const box = useRef(null)
  const mapRef = useRef(null)
  const ready = useRef(false)
  const latest = useRef({})
  latest.current = { features, onViewChange, onSelect, onProblem }

  useEffect(() => {
    let map
    try {
      map = new Map({
        container: box.current,
        style: mapStyle,
        ...(focus ? { center: focus, zoom: 14 } : { bounds: startBounds, fitBoundsOptions: { padding: 40, maxZoom: 14 } }),
        dragRotate: false,
        pitchWithRotate: false,
      })
    } catch {
      latest.current.onProblem('The map cannot be drawn on this device. Use the list below; it has the same records.')
      return undefined
    }
    mapRef.current = map
    map.touchZoomRotate.disableRotation()
    map.addControl(new NavigationControl({ showCompass: false }))
    map.addControl(new ScaleControl())

    map.on('load', () => {
      addIcons(map)
      ready.current = true
      showFeatures(map, latest.current.features)
      latest.current.onViewChange(readView(map))
    })
    map.on('moveend', () => ready.current && latest.current.onViewChange(readView(map)))
    map.on('error', (event) => {
      if (event.sourceId === 'basemap') latest.current.onProblem('The base map did not load. Records are still shown.')
    })
    map.on('click', async (event) => {
      if (!ready.current) return
      const { x, y } = event.point
      const area = [[x - 8, y - 8], [x + 8, y + 8]] // finger-sized target
      const [cluster] = map.queryRenderedFeatures(area, { layers: CLUSTER_LAYERS })
      if (cluster) {
        const zoom = await map.getSource(cluster.source).getClusterExpansionZoom(cluster.properties.cluster_id)
        map.easeTo({ center: cluster.geometry.coordinates, zoom })
        return
      }
      const found = map.queryRenderedFeatures(area, { layers: LAYERS_TO_CLICK })
      latest.current.onSelect([...new Set(found.map((feature) => feature.properties.stableId))])
    })
    return () => {
      ready.current = false
      map.remove()
    }
    // The map is built once. Later changes are handled by the effects below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (ready.current) showFeatures(mapRef.current, features)
  }, [features])

  const boundsKey = bounds?.join()
  const lastBounds = useRef(startBounds?.join())
  useEffect(() => {
    if (!mapRef.current || !boundsKey || boundsKey === lastBounds.current) return
    const keepFocus = focus && !lastBounds.current // opened from a village: stay there
    lastBounds.current = boundsKey
    if (keepFocus) return
    mapRef.current.fitBounds(bounds, { padding: 40, maxZoom: 14 })
  }, [boundsKey]) // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="map" role="region" aria-label="Map. The list below has the same records." />
}

function showFeatures(map, features) {
  for (const kind of KINDS) {
    map.getSource(kind).setData({
      type: 'FeatureCollection',
      features: features.filter((feature) => feature.properties.recordKind === kind),
    })
  }
}
