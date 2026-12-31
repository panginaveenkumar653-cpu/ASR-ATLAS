// Everything about how the map looks. MapView.jsx handles how it behaves.
import { ACCESS, ROAD_COLOR, STRUCTURE_COLOR } from '../config/access.js'

const tiles = import.meta.env.VITE_BASEMAP_TILES
export const hasBaseMap = Boolean(tiles)

const empty = { type: 'FeatureCollection', features: [] }
const clustered = { type: 'geojson', data: empty, cluster: true, clusterMaxZoom: 13, clusterRadius: 45 }

const pointLayers = (kind, icon, color) => [
  {
    id: `${kind}-clusters`, type: 'symbol', source: kind, filter: ['has', 'point_count'],
    layout: {
      'icon-image': `${kind}-cluster`, 'icon-allow-overlap': true, 'text-allow-overlap': true,
      'icon-size': ['step', ['get', 'point_count'], 0.75, 50, 0.95, 500, 1.2],
      'text-field': ['to-string', ['get', 'point_count']], 'text-font': ['sans-serif'], 'text-size': 13,
    },
    paint: { 'text-color': '#ffffff', 'text-halo-color': color, 'text-halo-width': 1 },
  },
  {
    id: `${kind}-points`, type: 'symbol', source: kind, filter: ['!', ['has', 'point_count']],
    layout: { 'icon-image': icon, 'icon-allow-overlap': true },
  },
]

export const LAYERS_TO_CLICK = ['structure-points', 'habitation-points', 'road-lines']
export const CLUSTER_LAYERS = ['structure-clusters', 'habitation-clusters']

export const mapStyle = {
  version: 8,
  sources: {
    ...(hasBaseMap && {
      basemap: { type: 'raster', tiles: [tiles], tileSize: 256, attribution: import.meta.env.VITE_BASEMAP_ATTRIBUTION || '' },
    }),
    road: { type: 'geojson', data: empty },
    structure: clustered,
    habitation: clustered,
  },
  layers: [
    { id: 'background', type: 'background', paint: { 'background-color': '#eef2ee' } },
    ...(hasBaseMap ? [{ id: 'basemap', type: 'raster', source: 'basemap' }] : []),
    { id: 'road-casing', type: 'line', source: 'road', paint: { 'line-color': '#ffffff', 'line-width': 6 } },
    { id: 'road-lines', type: 'line', source: 'road', paint: { 'line-color': ROAD_COLOR, 'line-width': 3 } },
    ...pointLayers('structure', 'structure', STRUCTURE_COLOR),
    ...pointLayers('habitation', ['match', ['get', 'accessStatus'],
      Object.keys(ACCESS), ['concat', 'access-', ['get', 'accessStatus']], 'access-unknown'], '#17261f'),
  ],
}

// Draws the icons in code, at double size so they stay sharp.
function drawIcon(shape, size, color, symbol = '') {
  const canvas = document.createElement('canvas')
  canvas.width = canvas.height = size * 2
  const pen = canvas.getContext('2d')
  pen.scale(2, 2)
  pen.fillStyle = color
  pen.strokeStyle = '#ffffff'
  pen.lineWidth = 2
  pen.beginPath()
  if (shape === 'circle') pen.arc(size / 2, size / 2, size / 2 - 1, 0, Math.PI * 2)
  else pen.rect(1, 1, size - 2, size - 2)
  pen.fill()
  pen.stroke()
  pen.fillStyle = '#ffffff'
  pen.font = `bold ${size * 0.6}px sans-serif`
  pen.textAlign = 'center'
  pen.textBaseline = 'middle'
  pen.fillText(symbol, size / 2, size / 2 + 1)
  return pen.getImageData(0, 0, size * 2, size * 2)
}

export function addIcons(map) {
  const add = (name, image) => map.addImage(name, image, { pixelRatio: 2 })
  for (const [key, { symbol, color }] of Object.entries(ACCESS)) add(`access-${key}`, drawIcon('circle', 22, color, symbol))
  add('structure', drawIcon('square', 16, STRUCTURE_COLOR))
  add('habitation-cluster', drawIcon('circle', 44, '#17261f'))
  add('structure-cluster', drawIcon('square', 40, STRUCTURE_COLOR))
}
