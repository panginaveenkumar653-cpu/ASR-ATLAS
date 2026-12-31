// How the map looks. The colours are read from the tokens in index.css.
import type { ExpressionSpecification, LayerSpecification, Map as MapLibreMap, SourceSpecification } from 'maplibre-gl'
import { EXISTING_LABEL, type AccessState, type WorkStatus } from '../../lib/words'

export interface Look { label: string; colour: string; symbol: string }

export const ACCESS_LOOK: Record<AccessState, Look> = {
  Connected: { label: 'Connected', colour: 'brand', symbol: '✓' },
  'Suspected unconnected': { label: 'Suspected unconnected', colour: 'suspected', symbol: '!' },
  'Confirmed unconnected': { label: 'Confirmed unconnected', colour: 'halted', symbol: '×' },
  Unknown: { label: 'Unknown', colour: 'not-started', symbol: '?' },
}
export const STATUS_LOOK: Record<WorkStatus | typeof EXISTING_LABEL, Look> = {
  'Not started': { label: 'Not started', colour: 'not-started', symbol: '–' },
  'In progress': { label: 'In progress', colour: 'in-progress', symbol: '›' },
  Halted: { label: 'Halted', colour: 'halted', symbol: '×' },
  'Completed, handover pending': { label: 'Completed, handover pending', colour: 'brand', symbol: '✓' },
  'Handed over': { label: 'Handed over', colour: 'brand', symbol: '✓' },
  [EXISTING_LABEL]: { label: EXISTING_LABEL, colour: 'existing', symbol: '' },
}
export const NO_STATUS: Look = { label: 'Status not recorded', colour: 'other-road', symbol: '?' }

const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(`--color-${name}`).trim() || '#000000'

const statusColour = (): ExpressionSpecification => [
  'match', ['get', 'status'],
  ...Object.entries(STATUS_LOOK).flatMap(([status, { colour }]) => [status, token(colour)]),
  token(NO_STATUS.colour),
] as unknown as ExpressionSpecification // a list built in code cannot have the library's fixed-length type

const empty = { type: 'FeatureCollection' as const, features: [] }
const clustered: SourceSpecification = { type: 'geojson', data: empty, cluster: true, clusterMaxZoom: 12, clusterRadius: 48 }
export const mapSources = (): Record<string, SourceSpecification> => ({
  circle: { type: 'geojson', data: empty }, route: { type: 'geojson', data: empty }, place: { type: 'geojson', data: empty }, damage: { type: 'geojson', data: empty },
  selected: { type: 'geojson', data: empty }, roads: { type: 'geojson', data: empty }, structures: clustered, habitations: clustered,
})

const isCluster: ExpressionSpecification = ['has', 'point_count']
const icon = (id: string, source: string, filter: ExpressionSpecification, image: ExpressionSpecification): LayerSpecification => ({
  id, source, type: 'symbol', filter, layout: { 'icon-image': image, 'icon-allow-overlap': true, 'icon-ignore-placement': true },
})
const points = (source: string, field: string): LayerSpecification[] => [
  icon(`${source}-point`, source, ['!', isCluster], ['concat', `${source}|`, ['coalesce', ['get', field], '']]),
  icon(`${source}-cluster`, source, isCluster, ['concat', `${source}#`, ['get', 'point_count_abbreviated']]),
]
const road = (id: string, filter: ExpressionSpecification | undefined, paint: object, cap: 'round' | 'butt' = 'round'): LayerSpecification => ({
  id, source: 'roads', type: 'line', ...(filter && { filter }), layout: { 'line-cap': cap, 'line-join': 'round' }, paint,
})

export const FIRST_LAYER = 'circle-area'
export const SHADE_LAYER = 'terrain-hills' // there only in 3D, see terrain.ts
export const mapLayers = (): LayerSpecification[] => {
  const colour = statusColour()
  const width: ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 8, 1.75, 13, 4]
  return [
    { id: FIRST_LAYER, source: 'circle', type: 'fill', paint: { 'fill-color': token('ink'), 'fill-opacity': 0.06 } },
    { id: 'circle-edge', source: 'circle', type: 'line', paint: { 'line-color': token('ink'), 'line-width': 2, 'line-dasharray': [4, 3] } },
    { id: 'selected-line', source: 'selected', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('ink'), 'line-width': 12, 'line-opacity': 0.45 } },
    road('roads-edge', undefined, { 'line-color': '#ffffff', 'line-width': ['interpolate', ['linear'], ['zoom'], 8, 3, 13, 7] }),
    // Dashes and dots say the same as the colour, for people who cannot tell the colours apart.
    road('roads-solid', ['!', ['in', ['coalesce', ['get', 'status'], ''], ['literal', ['Halted', 'Not started']]]], { 'line-color': colour, 'line-width': width }),
    road('roads-dashed', ['==', ['get', 'status'], 'Halted'], { 'line-color': colour, 'line-width': width, 'line-dasharray': [3, 2] }, 'butt'),
    road('roads-dotted', ['==', ['get', 'status'], 'Not started'], { 'line-color': colour, 'line-width': width, 'line-dasharray': [0, 2] }),
    // The way to a facility: black with a white middle, unlike every road status.
    { id: 'route-edge', source: 'route', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('ink'), 'line-width': 9 } },
    { id: 'route-line', source: 'route', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('white'), 'line-width': 3 } },
    // Red with white dashes on it: unlike a halted road, which is red with gaps.
    { id: 'damage-line', source: 'damage', type: 'line', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: { 'line-color': token('halted'), 'line-width': 10 } },
    { id: 'damage-dash', source: 'damage', type: 'line', paint: { 'line-color': token('white'), 'line-width': 4, 'line-dasharray': [1.5, 1.5] } },
    ...points('structures', 'status'),
    ...points('habitations', 'access'),
    { id: 'damage-point', source: 'damage', type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 8, 'circle-color': token('halted'), 'circle-stroke-color': token('white'), 'circle-stroke-width': 4 } },
    { id: 'selected-ring', source: 'selected', type: 'circle', filter: ['==', ['geometry-type'], 'Point'], paint: { 'circle-radius': 17, 'circle-opacity': 0, 'circle-stroke-color': token('ink'), 'circle-stroke-width': 4 } },
    { id: 'place-point', source: 'place', type: 'circle', paint: { 'circle-radius': 9, 'circle-color': token('white'), 'circle-stroke-color': token('ink'), 'circle-stroke-width': 5 } },
  ]
}
export const RECORD_LAYERS = ['habitations-point', 'structures-point', 'roads-solid', 'roads-dashed', 'roads-dotted']
export const DAMAGE_LAYERS = ['damage-line', 'damage-point']
export const CLUSTER_LAYERS = ['habitations-cluster', 'structures-cluster']

// Icons are drawn when first needed: circles for habitations, squares for structures.
// Cluster numbers are drawn too, so the map needs no font files from another service.
export function drawMissingIcons(map: MapLibreMap) {
  map.on('styleimagemissing', ({ id }) => {
    const match = /^(habitations|structures)([|#])(.*)$/.exec(id)
    if (!match || map.hasImage(id)) return
    const [, source, kind, text = ''] = match
    const isCount = kind === '#'
    const looks: Record<string, Look> = source === 'habitations' ? ACCESS_LOOK : STATUS_LOOK
    const look = looks[text] ?? { ...NO_STATUS, colour: 'not-started' }
    const size = isCount ? 26 + text.length * 5 : source === 'habitations' ? 20 : 18
    const image = drawIcon(source === 'habitations', size, isCount ? 'ink' : look.colour, isCount ? text : look.symbol)
    if (image) map.addImage(id, image, { pixelRatio: 2 })
  })
}

function drawIcon(isRound: boolean, size: number, colour: string, text: string): ImageData | null {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * 2 // double size, so it stays sharp
  const pen = canvas.getContext('2d')
  if (!pen) return null
  pen.scale(2, 2)
  pen.fillStyle = token(colour)
  pen.strokeStyle = '#ffffff'
  pen.lineWidth = 2
  pen.beginPath()
  if (isRound) pen.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2)
  else pen.rect(1, 1, size - 2, size - 2)
  pen.fill()
  pen.stroke()
  pen.fillStyle = '#ffffff'
  pen.font = `bold ${text.length > 1 ? 13 : size * 0.7}px sans-serif`
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.fillText(text, size / 2, size / 2 + 1)
  return pen.getImageData(0, 0, size * 2, size * 2)
}
