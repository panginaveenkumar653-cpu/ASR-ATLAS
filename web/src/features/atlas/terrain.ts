// Hills on the map. The map is flat until someone asks for them, and flat again if anything goes wrong.
import type { Map as MapLibreMap, MapSourceDataEvent } from 'maplibre-gl'
import { env } from '../../lib/env'
import { FIRST_LAYER, SHADE_LAYER } from './mapLook'

const HEIGHTS = 'terrain'
const SHADE = 'terrain-shade' // a second source: MapLibre draws the hills sharper that way
const LOAD_MS = 20_000
const TILT_MS = 1_000
const FEWEST_FRAMES = 8 // a second
const flat = (why: string) => `${why} The map is flat again. Everything else still works.`
const GAP = 'There is no height data for part of this area. Ground that looks flat there may not be flat.'
const NOT_LOADED = flat('The hills could not be loaded.')

interface Hooks {
  /** Ends 3D from outside, and removes every listener. */
  signal: AbortSignal
  /** Something broke later on. The caller must switch 3D off. */
  onBroken: (problem: string) => void
  /** Heights are missing for part of the view. */
  onGap: (message: string) => void
}

/** Raises the hills and tilts the map around the same middle. Returns a problem in words, or null when it worked. */
export async function startTerrain(map: MapLibreMap, { signal, onBroken, onGap }: Hooks): Promise<string | null> {
  if (!env.terrainUrl) return 'No height data is set for this website, so there is no 3D.'
  let loadedTiles = 0
  let hasGap = false
  let isStarted = false
  let fail: (problem: string) => void = () => {}
  const failed = new Promise<string>((resolve) => { fail = resolve })

  const onError = (event: object) => {
    if (!('sourceId' in event) || (event.sourceId !== HEIGHTS && event.sourceId !== SHADE)) return
    if (isStarted) onGap('Part of the height data did not load. Ground that looks flat there may not be flat.')
    else fail(NOT_LOADED)
  }
  // A missing tile (404) is not an error for MapLibre: it draws flat ground there. That would be a false statement.
  const onData = (event: MapSourceDataEvent) => {
    if (event.sourceId !== HEIGHTS || !event.tile) return
    const { state } = event.tile as { state?: string }
    if (state === 'loaded') loadedTiles += 1
    if (state !== 'errored') return
    hasGap = true
    if (isStarted) onGap(GAP)
  }
  const onLost = () => { if (isStarted) onBroken(flat('This device could not go on drawing the hills.')); else fail(flat('This device cannot draw the hills.')) }
  map.on('error', onError)
  map.on('sourcedata', onData)
  map.on('webglcontextlost', onLost)
  signal.addEventListener('abort', () => { map.off('error', onError); map.off('sourcedata', onData); map.off('webglcontextlost', onLost); fail('') }, { once: true })

  const start = async (): Promise<string | null> => {
    // The TileJSON behind this address also says the encoding, the zoom levels and the credit line.
    for (const id of [HEIGHTS, SHADE]) map.addSource(id, { type: 'raster-dem', url: env.terrainUrl ?? '' })
    map.addLayer({ id: SHADE_LAYER, type: 'hillshade', source: SHADE, paint: { 'hillshade-exaggeration': 0.5 } }, FIRST_LAYER)
    map.setTerrain({ source: HEIGHTS, exaggeration: 1 }) // true heights, never stretched
    await Promise.race([new Promise((resolve) => { void map.once('idle', resolve) }), new Promise((resolve) => { setTimeout(resolve, LOAD_MS) })])
    if (signal.aborted) return null
    if (loadedTiles === 0) return flat('There is no height data for this area.')
    const speed = await tilt(map)
    return speed !== null && speed < FEWEST_FRAMES ? flat('This device draws the hills too slowly.') : null
  }
  const problem = await Promise.race([start().catch(() => NOT_LOADED), failed])
  isStarted = true
  if (!problem && hasGap && !signal.aborted) onGap(GAP)
  return signal.aborted ? null : problem
}

/** Frames in each second while the map tilts, or null if there was no time to measure. */
async function tilt(map: MapLibreMap): Promise<number | null> {
  let frames = 0
  const count = () => { frames += 1 }
  const startedAt = performance.now()
  map.on('render', count)
  const isDone = new Promise((resolve) => { void map.once('moveend', resolve) })
  map.easeTo({ center: map.getCenter(), pitch: 60, duration: TILT_MS })
  await isDone
  map.off('render', count)
  const seconds = (performance.now() - startedAt) / 1000
  return seconds < 0.5 ? null : frames / seconds // shorter: the user took over, or asked for less motion
}

/** Flat, north up, the same middle. The heights are removed, so they use no memory. */
export function stopTerrain(map: MapLibreMap) {
  map.setTerrain(null)
  if (map.getLayer(SHADE_LAYER)) map.removeLayer(SHADE_LAYER)
  for (const id of [HEIGHTS, SHADE]) if (map.getSource(id)) map.removeSource(id)
  map.easeTo({ center: map.getCenter(), pitch: 0, bearing: 0, duration: 400 })
}

/** Turning is only allowed in 3D. The flat map always has north at the top. */
export function allowTurning(map: MapLibreMap, isAllowed: boolean) {
  if (isAllowed) { map.dragRotate.enable(); map.touchZoomRotate.enableRotation(); map.touchPitch.enable(); map.keyboard.enableRotation() }
  else { map.dragRotate.disable(); map.touchZoomRotate.disableRotation(); map.touchPitch.disable(); map.keyboard.disableRotation() }
}
