// The only place that reads the environment. All values are public.
const clean = (value: string | undefined) => value?.trim() || null

export const env = {
  apiUrl: (clean(import.meta.env.VITE_API_URL) ?? '/api/v1').replace(/\/$/, ''),
  terrainUrl: clean(import.meta.env.VITE_TERRAIN_URL), // null: no height data chosen yet, so no 3D
  mapStyleUrl: clean(import.meta.env.VITE_MAP_STYLE_URL), // null: no map source approved yet
}
