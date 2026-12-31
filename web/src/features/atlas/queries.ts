import { useInfiniteQuery, useQueries, useQuery } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { request } from '../../api/client'
import { buildQuery, LAYERS, mapSchema, optionsSchema, recordPageSchema, searchSchema, summarySchema, type AtlasView } from './model'

export const useOptions = () =>
  useQuery({ queryKey: ['filters'], queryFn: ({ signal }) => request('/filters', { schema: optionsSchema, signal }), staleTime: 10 * 60_000 })

export const useSummary = (query: string) =>
  useQuery({ queryKey: ['atlas', 'summary', query], queryFn: ({ signal }) => request(`/atlas/summary?${query}`, { schema: summarySchema, signal }) })

export function useRecords(query: string, onlyUnmapped: boolean) {
  const path = `/atlas/records?${query}${onlyUnmapped ? '&mapped=false' : ''}`
  return useInfiniteQuery({
    queryKey: ['atlas', 'records', path],
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => request(`${path}${pageParam ? `&cursor=${encodeURIComponent(pageParam)}` : ''}`, { schema: recordPageSchema, signal }),
    getNextPageParam: (page) => page.nextCursor,
  })
}

/** One request for each layer that is on, so switching a layer does not load the others again. */
export const useMapLayers = (view: AtlasView) => useQueries({
  queries: LAYERS.map((layer) => {
    const query = buildQuery({ filters: view.filters, layers: [layer] })
    return {
      queryKey: ['atlas', 'map', query],
      queryFn: ({ signal }: { signal: AbortSignal }) => request(`/atlas/map?${query}`, { schema: mapSchema, signal }),
      enabled: view.layers.includes(layer),
      staleTime: 5 * 60_000,
      refetchOnWindowFocus: false, // large
    }
  }),
})

const WAIT_MS = 250
const MIN_LETTERS = 2

/** Asks once typing has stopped for 250 ms. A newer search cancels the older request. */
export function useSearch(text: string) {
  const term = text.trim()
  const [settled, setSettled] = useState('')
  useEffect(() => {
    const timer = setTimeout(() => setSettled(term), WAIT_MS)
    return () => clearTimeout(timer)
  }, [term])
  const isLongEnough = term.length >= MIN_LETTERS
  const result = useQuery({
    queryKey: ['search', term],
    queryFn: ({ signal }) => request(`/search?q=${encodeURIComponent(term)}`, { schema: searchSchema, signal }),
    enabled: isLongEnough && settled === term,
  })
  return { ...result, isLongEnough }
}
