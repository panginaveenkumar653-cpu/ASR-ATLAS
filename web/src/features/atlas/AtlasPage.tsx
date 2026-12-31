import { useQueryClient } from '@tanstack/react-query'
import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { describeError } from '../../api/errors'
import { EmptyState, ErrorState, Skeleton } from '../../components/States'
import { formatNumber } from '../../lib/format'
import { marksOf, useOpenDamage } from '../damage/model'
import HabitationDashboard from '../habitation/HabitationDashboard'
import { placeOf, type Km } from '../habitation/model'
import type { Place } from '../habitation/model'
import { useHabitation } from '../habitation/queries'
import Chooser from './Chooser'
import ExportButton from './ExportButton'
import Legend from './Legend'
import type { LayerData } from './MapView'
import { buildQuery, keyOf, titleText, type AtlasFeature, type AtlasRecord, type AtlasView, type SearchItem } from './model'
import { useMapLayers, useOptions, useRecords, useSummary } from './queries'
import { RecordDetail, RecordRow } from './RecordParts'
import SearchBox from './SearchBox'
import SharedFilters from './SharedFilters'
import { useAtlasView } from './useAtlasView'

const MapView = lazy(() => import('./MapView')) // a large file, loaded only for this page

export default function AtlasPage() {
  const navigate = useNavigate()
  const cache = useQueryClient()
  const options = useOptions()
  const atlas = useAtlasView(options.data)
  const { view, selectedKey, onlyUnmapped, select } = atlas
  const query = buildQuery(view)
  const summary = useSummary(query)
  const list = useRecords(query, onlyUnmapped)
  const { data, features, isComplete, problem: layerError, retry } = useMapData(view)
  const [mapProblem, setMapProblem] = useState<string | null>(null)
  const [choices, setChoices] = useState<AtlasRecord[]>([])
  const [sheet, setSheet] = useState<'small' | 'half' | 'full'>('small')
  const [showFilters, setShowFilters] = useState(false)
  const [isLegendOpen, setIsLegendOpen] = useState(() => window.innerWidth >= 1024)
  const [place, setPlace] = useState<Place | null>(null)

  // Drawn over the records, and never part of a count.
  const showsDamage = atlas.showDamage && view.layers.includes('roads')
  const damage = useOpenDamage(new URLSearchParams(view.filters).toString(), showsDamage)
  const marks = useMemo(() => (showsDamage ? marksOf(damage.data ?? []) : []), [showsDamage, damage.data])

  // A selected village shows its whole dashboard beside the map, with its distance circle.
  const villageId = selectedKey?.startsWith('habitations:') ? selectedKey.slice('habitations:'.length) : null
  const { km } = atlas
  const centre = useHabitation(villageId).data?.location ?? null
  const circle = useMemo(() => centre && { centre, km }, [centre, km])
  useEffect(() => { setPlace(null) }, [selectedKey, km])
  useEffect(() => { if (villageId) setIsLegendOpen(false) }, [villageId]) // makes room for the circle

  const rows = useMemo(() => list.data?.pages.flatMap((page) => page.items) ?? [], [list.data])
  const listTotal = list.data?.pages[0]?.total
  const feature = (selectedKey && features.get(selectedKey)) || null
  // From the map, the loaded list, or the search result that was just chosen.
  const record = selectedKey === null ? null : feature?.properties ?? rows.find((row) => keyOf(row) === selectedKey) ?? cache.getQueryData<AtlasRecord>(['chosen', selectedKey]) ?? null

  const choose = useCallback((key: string) => {
    setChoices([])
    setSheet((now) => (now === 'small' ? 'half' : now))
    select(key)
  }, [select])
  const onPick = useCallback((keys: string[]) => {
    const damaged = keys.find((key) => key.startsWith('damage:'))
    if (damaged) { void navigate(`/damage?id=${encodeURIComponent(damaged.slice('damage:'.length))}`); return }
    const [only] = keys
    if (keys.length === 1 && only) { choose(only); return }
    setChoices(keys.flatMap((key) => features.get(key)?.properties ?? []))
  }, [choose, features, navigate])
  useEffect(() => { setChoices([]) }, [query])

  function onSearch(item: SearchItem) {
    const { kind, ...fields } = item
    if (kind === 'village') { void navigate(`/habitations/${encodeURIComponent(item.id)}`); return }
    if (kind === 'work') { void navigate(`/works/${encodeURIComponent(item.workId ?? item.id)}`); return }
    // Shown on the map with all filters off, so that it cannot be hidden by one.
    const found: AtlasRecord = { ...fields, layer: kind === 'road' ? 'roads' : 'structures' }
    cache.setQueryData(['chosen', keyOf(found)], found)
    setSheet('half')
    void navigate(`/?${new URLSearchParams({ selected: keyOf(found) })}`)
  }

  const activeFilters = Object.keys(view.filters).length
  const expected = onlyUnmapped ? summary.data?.unmapped : summary.data?.total
  const countsDiffer = summary.data && !summary.isFetching && !list.isFetching &&
    (summary.data.mapped + summary.data.unmapped !== summary.data.total || (listTotal !== undefined && listTotal !== expected))

  return (
    <>
      <title>Atlas · ASR ATLAS</title>
      <h1 className="sr-only">Atlas</h1>
      <div className="mb-3 flex flex-wrap items-end gap-3">
        <SearchBox onChoose={onSearch} />
        <button type="button" className="btn lg:hidden" aria-expanded={showFilters} aria-controls="atlas-filters" onClick={() => setShowFilters(!showFilters)}>
          Filters{activeFilters > 0 && ` (${activeFilters})`}
        </button>
      </div>
      <div id="atlas-filters" className={`mb-3 ${showFilters ? '' : 'hidden lg:block'}`}>
        <SharedFilters atlas={atlas} options={options} />
      </div>

      {/* Laptop: list, map, record. Phone: the map, with the list or the record in a sheet over it. */}
      <div className={`relative h-[calc(100dvh-13rem)] lg:h-[calc(100dvh-10rem)] min-h-120 overflow-hidden rounded border border-line lg:grid ${villageId ? 'lg:grid-cols-[17rem_1fr_27rem]' : selectedKey ? 'lg:grid-cols-[20rem_1fr_19rem]' : 'lg:grid-cols-[20rem_1fr]'}`}>
        <div className="relative h-full min-w-0 lg:order-2">
          <Suspense fallback={<div className="p-4"><Skeleton label="Loading map" /></div>}>
            <MapView data={data} layers={view.layers} features={features} selected={feature} fitKey={new URLSearchParams(view.filters).toString()} isComplete={isComplete} circle={circle} place={place} damage={marks} has3D freeSpace={isLegendOpen ? 'besideLegend' : 'aboveSheet'} onPick={onPick} onProblem={setMapProblem} />
          </Suspense>
          <Legend isOpen={isLegendOpen} onToggle={() => setIsLegendOpen(!isLegendOpen)} layers={view.layers} onChange={atlas.setLayers} damage={{ isOn: atlas.showDamage, onChange: atlas.setShowDamage, result: damage }} />
          {/* Beside the legend when it is open, else under its button. Clear of the zoom and 3D buttons on the right. */}
          <div className={`pointer-events-none absolute top-15 right-32 left-2 z-1 grid justify-items-start gap-2 *:pointer-events-auto ${isLegendOpen ? 'lg:top-2 lg:left-68' : ''}`}>
            {!isComplete && !layerError && <p role="status" className="rounded border border-line bg-white px-3 py-1 text-sm">Loading records on the map…</p>}
            {layerError && <p role="alert" className="rounded border border-halted bg-white px-3 py-2 text-sm">Some records are not on the map. {describeError(layerError).title}. <button type="button" className="btn" onClick={retry}>Retry</button></p>}
            {mapProblem && <p role="status" className="flex items-center gap-2 rounded border border-suspected bg-white py-1 pl-3 text-sm">{mapProblem}<button type="button" className="min-h-11 px-3 font-medium underline" onClick={() => setMapProblem(null)}>Hide</button></p>}
            {choices.length > 1 && <Chooser records={choices} onChoose={choose} onClose={() => setChoices([])} />}
          </div>
        </div>

        <div className={`absolute inset-x-0 bottom-0 z-10 flex flex-col border-t-2 border-field bg-white lg:contents ${{ small: 'h-16', half: 'h-1/2', full: 'h-full' }[sheet]}`}>
          <div className="flex min-h-15 shrink-0 items-center justify-between gap-2 px-3 lg:hidden">
            <strong>{selectedKey ? 'Selected record' : <CountLine summary={summary} />}</strong>
            <span className="flex gap-1">
              <button type="button" className="btn" aria-label="Make the list larger" disabled={sheet === 'full'} onClick={() => setSheet(sheet === 'small' ? 'half' : 'full')}>▲</button>
              <button type="button" className="btn" aria-label="Make the list smaller" disabled={sheet === 'small'} onClick={() => setSheet(sheet === 'full' ? 'half' : 'small')}>▼</button>
            </span>
          </div>

          <section aria-label="Records" className={`min-h-0 flex-1 overflow-y-auto border-line lg:order-1 lg:block lg:border-r ${selectedKey || sheet === 'small' ? 'hidden' : ''}`}>
            <div className="grid gap-2 border-b border-line p-3">
              <p className="hidden font-medium lg:block"><CountLine summary={summary} /></p>
              {summary.error && !summary.data && <ErrorState error={summary.error} onRetry={() => summary.refetch()} />}
              {summary.data && summary.data.unmapped > 0 && (
                <button type="button" className="btn" aria-pressed={onlyUnmapped} onClick={() => atlas.setOnlyUnmapped(!onlyUnmapped)}>
                  {onlyUnmapped ? 'Show all records' : `Unmapped (${formatNumber(summary.data.unmapped)})`}
                </button>
              )}
              {summary.data && <ExportButton key={query} query={query} total={summary.data.total} />}
              {countsDiffer && <p role="alert" className="text-sm font-medium text-halted">The totals from the server do not agree. Reload the page, and report it if this stays.</p>}
            </div>
            {list.isPending && <div className="p-3"><Skeleton label="Loading records" lines={6} /></div>}
            {list.error && rows.length === 0 && <div className="p-3"><ErrorState error={list.error} onRetry={() => list.refetch()} /></div>}
            {listTotal === 0 && <div className="p-3"><EmptyState title="No records">{onlyUnmapped ? 'Every record here is on the map.' : 'Nothing matches these filters.'}</EmptyState></div>}
            {rows.length > 0 && listTotal !== undefined && (
              <>
                <h2 className="px-3 py-2 text-sm" data-testid="list-total">{onlyUnmapped ? 'Unmapped records' : 'All records'}: {formatNumber(listTotal)}</h2>
                <ul className="border-t border-line">
                  {rows.map((row) => <li key={keyOf(row)}><RecordRow record={row} isSelected={keyOf(row) === selectedKey} onSelect={() => choose(keyOf(row))} /></li>)}
                </ul>
                <div className="p-3">
                  <p className="text-sm text-muted">Showing {formatNumber(rows.length)} of {formatNumber(listTotal)}</p>
                  {list.isFetchNextPageError && <p role="alert" className="text-sm text-halted">{describeError(list.error).title}.</p>}
                  {list.hasNextPage && <button type="button" className="btn mt-2" disabled={list.isFetchingNextPage} onClick={() => list.fetchNextPage()}>{list.isFetchingNextPage ? 'Loading…' : 'Show more'}</button>}
                </div>
              </>
            )}
          </section>

          {selectedKey && (
            <section aria-label="Selected record" className={`min-h-0 flex-1 overflow-y-auto border-line p-3 lg:order-3 lg:block lg:border-l ${sheet === 'small' ? 'hidden' : ''}`}>
              {villageId ? (
                <HabitationDashboard key={villageId} id={villageId} km={km} onKm={(next: Km) => atlas.setKm(next)} heading="h2" selectedKey={null}
                  onShowWork={(item) => setPlace(placeOf(item))} onShowPlace={setPlace} linkToVillage={atlas.linkToVillage}
                  actions={<>
                    <Link className="btn" to={`/habitations/${encodeURIComponent(villageId)}?km=${km}`}>Full page and PDF</Link>
                    <button type="button" className="btn" onClick={() => select(null)}>Close</button>
                  </>} />
              ) : (
              <>
              <SelectedTitle key={selectedKey} text={record ? titleText(record) : 'Record not loaded'} onClose={() => select(null)} />
              {record && <RecordDetail record={record} />}
              {record && !feature && isComplete && <p className="mt-3 text-sm text-muted">This record has no location, so it is not on the map.</p>}
              {!record && (isComplete ? <p>It is not among the records loaded here. Search for it, or clear the filters.</p> : <Skeleton label="Loading record" />)}
              </>
              )}
            </section>
          )}
        </div>
      </div>
    </>
  )
}

function CountLine({ summary }: { summary: ReturnType<typeof useSummary> }) {
  if (!summary.data) return <>{summary.error ? 'Count not available' : 'Counting…'}</>
  const { total, mapped, unmapped } = summary.data
  return <span data-testid="count">{formatNumber(total)} records: {formatNumber(mapped)} on map, {formatNumber(unmapped)} unmapped</span>
}

function SelectedTitle({ text, onClose }: { text: string; onClose: () => void }) {
  const title = useRef<HTMLHeadingElement>(null)
  // On a phone the list is replaced by the record, so the keyboard position moves here too.
  useEffect(() => { if (window.innerWidth < 1024) title.current?.focus() }, [])
  return (
    <div className="mb-3 flex items-start justify-between gap-2">
      <h2 ref={title} tabIndex={-1} className="min-w-0 break-words outline-none">{text}</h2>
      <button type="button" className="btn" onClick={onClose}>Close</button>
    </div>
  )
}

const NO_FEATURES: ReadonlyMap<string, AtlasFeature> = new Map()

function useMapData(view: AtlasView) {
  const [habitations, roads, structures] = useMapLayers(view)
  const all = [habitations, roads, structures].filter((result) => result !== undefined)
  const [points, lines, buildings] = [habitations?.data ?? null, roads?.data ?? null, structures?.data ?? null]
  const data = useMemo<LayerData>(() => ({ habitations: points, roads: lines, structures: buildings }), [points, lines, buildings])
  const features = useMemo(() => {
    const loaded = view.layers.flatMap((layer) => data[layer]?.features ?? [])
    // A road that serves many villages has one ID, so it is here once.
    return loaded.length === 0 ? NO_FEATURES : new Map(loaded.map((feature) => [keyOf(feature.properties), feature]))
  }, [data, view.layers])
  const failed = all.filter((result) => result.isError)
  return {
    data, features,
    isComplete: view.layers.every((layer) => data[layer] !== null),
    problem: failed[0]?.error ?? null,
    retry: () => failed.forEach((result) => void result.refetch()),
  }
}
