import type { Map as MapLibreMap, StyleSpecification } from 'maplibre-gl'
import { env } from '../../lib/env'
import { SHADE_LAYER } from './mapLook'

// The base map comes from another service, so no cookie is sent and the API client is not used.
async function loadStyle(url: string, signal: AbortSignal): Promise<StyleSpecification> {
  const response = await fetch(url, { credentials: 'omit', signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]) })
  if (!response.ok) throw new Error('Base map refused')
  const style = await response.json() as StyleSpecification
  if (style.version !== 8 || !Array.isArray(style.layers)) throw new Error('Not a map style')
  return style
}

/**
 * Slips the base map under the records that are already drawn. If any of this fails, the records stay.
 * Returns a message for the user, or null when all went well.
 */
export async function addBaseMap(map: MapLibreMap, belowLayer: string, signal: AbortSignal): Promise<string | null> {
  if (!env.mapStyleUrl) return 'No base map is set. Records are drawn on a plain background.'
  try {
    const style = await loadStyle(env.mapStyleUrl, signal)
    if (signal.aborted) return null
    if (style.glyphs) map.setGlyphs(style.glyphs)
    if (typeof style.sprite === 'string') map.setSprite(style.sprite)
    for (const [id, source] of Object.entries(style.sources)) map.addSource(`base-${id}`, source)
    const below = map.getLayer(SHADE_LAYER) ? SHADE_LAYER : belowLayer // 3D may be on already
    for (const layer of style.layers) {
      map.addLayer({ ...layer, id: `base-${layer.id}`, ...('source' in layer && { source: `base-${layer.source}` }) } as typeof layer, below)
    }
    return null
  } catch {
    return signal.aborted ? null : 'The base map did not load. Records and the list still work.'
  }
}
