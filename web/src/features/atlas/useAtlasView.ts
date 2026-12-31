import { useCallback, useMemo } from 'react'
import { useUrlState } from '../../lib/useUrlState'
import { readKm, type Km } from '../habitation/model'
import { FILTERS, FLAGS, LAYERS, readView, type Layer, type Options } from './model'

/** The whole view lives in the address, so a link, a reload and Back show the same thing. */
export function useAtlasView(options: Options | undefined) {
  const [params, setParams] = useUrlState()
  const view = useMemo(() => readView(params), [params])
  const selectedKey = params.get('selected')
  const onlyUnmapped = params.get('unmapped') === 'true'

  const change = useCallback((values: Record<string, string | null>, replace = false) => {
    const next = new URLSearchParams(params)
    for (const [name, value] of Object.entries(values)) {
      if (value) next.set(name, value)
      else next.delete(name)
    }
    setParams(next, { replace })
  }, [params, setParams])

  const linkToVillage = useCallback((id: string) => {
    const next = new URLSearchParams(params)
    next.set('selected', `habitations:${id}`)
    return `/?${next}`
  }, [params])

  return {
    showDamage: params.get('damage') !== 'off',
    setShowDamage: (value: boolean) => change({ damage: value ? null : 'off' }),
    params, view, selectedKey, onlyUnmapped, linkToVillage,
    km: readKm(params),
    setKm: (km: Km) => change({ km: String(km) }),
    // The chosen record may not match the new filter, so it is closed.
    setFilter: (name: string, value: string | null) => {
      const gp = view.filters.gp
      const gpStays = name !== 'mandal' || !value || options?.gp?.some((option) => option.value === gp && option.mandal === value)
      change({ [name]: value, ...(gp && !gpStays && { gp: null }), selected: null })
    },
    clearFilters: () => change({ ...Object.fromEntries([...FILTERS, ...FLAGS].map(({ name }) => [name, null])), selected: null }),
    setLayers: (layers: readonly Layer[]) => change({ layers: layers.length === LAYERS.length ? null : layers.join(','), selected: null }),
    setOnlyUnmapped: (value: boolean) => change({ unmapped: value ? 'true' : null, selected: null }),
    // Moving from one record to the next does not fill up the Back button.
    select: (key: string | null) => change({ selected: key }, selectedKey !== null && key !== null),
  }
}
