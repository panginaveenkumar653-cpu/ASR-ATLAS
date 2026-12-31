import { useInfiniteQuery } from '@tanstack/react-query'
import { useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { request } from '../../api/client'
import { AccessBadge } from '../../components/Badge'
import { StaleNote } from '../../components/Section'
import { EmptyState, ErrorState, Skeleton } from '../../components/States'
import Value, { DateText, Distance } from '../../components/Value'
import { describeError } from '../../api/errors'
import { formatNumber } from '../../lib/format'
import SharedFilters from '../atlas/SharedFilters'
import { useOptions } from '../atlas/queries'
import { useAtlasView } from '../atlas/useAtlasView'
import { FACTOR_NAMES, FACTORS, faultOf, missingOf, priorityPageSchema, type PriorityVillage, type Weights } from './model'

const FILTER_NAMES = ['mandal', 'gp'] as const

function usePriority(query: string) {
  return useInfiniteQuery({
    queryKey: ['atlas', 'priority', query], // under "atlas", so an access decision or an accepted report loads it again
    initialPageParam: null as string | null,
    queryFn: ({ signal, pageParam }) => {
      const ask = [query, pageParam && `cursor=${encodeURIComponent(pageParam)}`].filter(Boolean).join('&')
      return request(`/access-priority${ask && `?${ask}`}`, { schema: priorityPageSchema, signal })
    },
    getNextPageParam: (page) => page.nextCursor,
  })
}

/** Which villages need access most, and why. */
export default function PriorityPage() {
  const options = useOptions()
  const atlas = useAtlasView(options.data)
  const { filters } = atlas.view
  const query = new URLSearchParams(FILTER_NAMES.flatMap((name) => (filters[name] ? [[name, filters[name]]] : []))).toString()
  const list = usePriority(query)
  const pages = list.data?.pages
  const last = pages?.at(-1)
  const villages = pages?.flatMap(({ items }) => items) ?? []
  const isApproved = pages?.every(({ weights }) => weights.approved === true) ?? false
  const retry = () => void list.refetch()
  return (
    <>
      <title>Access priority · ASR ATLAS</title>
      <h1>Access priority</h1>
      <p className="mb-3">Villages that may need access most, with the reasons for each. It helps to choose where to look first. An officer decides.</p>
      <div className="mb-4"><SharedFilters atlas={atlas} options={options} only={FILTER_NAMES} /></div>
      {last && pages ? (
        <>
          {list.error && !list.isFetchNextPageError && <StaleNote onRetry={retry} />}
          <WeightsNote weights={last.weights} isApproved={isApproved} />
          <p className="my-2 font-medium" data-testid="list-total">{formatNumber(last.total)} {last.total === 1 ? 'village' : 'villages'}</p>
          {last.total === 0 ? <EmptyState title="No villages">Nothing matches these filters.</EmptyState> : (
            <>
              <ol aria-label="Villages by access priority" className="grid gap-3">{villages.map((village) => <VillageCard key={village.id} village={village} isApproved={isApproved} />)}</ol>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <p role="status">Showing {formatNumber(villages.length)} of {formatNumber(last.total)}</p>
                {list.isFetchNextPageError && <p role="alert" className="text-sm text-halted">{describeError(list.error).title}.</p>}
                {list.hasNextPage && <button type="button" className="btn" disabled={list.isFetchingNextPage} onClick={() => void list.fetchNextPage()}>{list.isFetchingNextPage ? 'Loading…' : 'Show more'}</button>}
              </div>
            </>
          )}
        </>
      ) : list.error ? <ErrorState error={list.error} onRetry={retry} /> : <Skeleton label="Loading villages" lines={8} />}
    </>
  )
}

function WeightsNote({ weights: { items, approvedBy, approvedAt }, isApproved }: { weights: Weights; isApproved: boolean }) {
  const [isOpen, setIsOpen] = useState(true)
  const sum = items.reduce((all, { weight }) => all + weight, 0)
  return (
    <section aria-labelledby="weights" className={`rounded border-2 p-3 ${isApproved ? 'border-line' : 'border-dashed border-suspected'}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="weights">{isApproved ? 'Approved weights' : <><span aria-hidden="true">⚠ </span>Draft weights, not yet agreed</>}</h2>
        <button type="button" className="btn" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>{isOpen ? 'Hide the weights' : 'Show the weights'}</button>
      </div>
      {isApproved && <p className="text-sm">Approved by <Value>{approvedBy}</Value>, <DateText value={approvedAt} /></p>}
      {isOpen && (
        <dl className="mt-2 grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
          {FACTOR_NAMES.map((name) => {
            const item = items.find(({ factor }) => factor === name)
            return <div key={name}><dt className="text-sm text-muted">{FACTORS[name]}</dt><dd><strong>{item && formatNumber(item.weight)}%</strong><br /><span className="text-sm">Rule: <Value>{item?.rule}</Value></span></dd></div>
          })}
        </dl>
      )}
      {Math.abs(sum - 100) > 0.01 && <p role="alert" className="mt-2 text-sm font-medium text-halted">The weights add up to {formatNumber(sum)}%, not 100%.</p>}
      <p className="mt-2 text-sm">A value that is not recorded is left out of the score. It is never taken as 0. It lowers the confidence.</p>
    </section>
  )
}

const Straight = ({ metres }: { metres: number | null }) => <><Distance metres={metres} />{metres !== null && ', straight line'}</>
const Reason = ({ name, points, children }: { name: string; points: number | null; children: ReactNode }) => (
  <div className="min-w-0"><dt className="text-sm text-muted">{name}</dt><dd>{children}<br /><small className="font-medium">{points === null ? 'Not scored' : `${formatNumber(points)} ${points === 1 ? 'point' : 'points'}`}</small></dd></div>
)

function VillageCard({ village, isApproved }: { village: PriorityVillage; isApproved: boolean }) {
  const { id, rank, name, gp, mandal, access, score, confidence, reasons: { distance, doli, households, facilities } } = village
  const [missing, fault] = [missingOf(village), faultOf(village)]
  return (
    <li className="grid grid-cols-1 gap-x-6 gap-y-3 rounded border border-line p-3 lg:grid-cols-[17rem_1fr]">
      <div className="grid min-w-0 content-start justify-items-start gap-1">
        <h3><Link className="inline-block py-1" to={`/habitations/${encodeURIComponent(id)}`}><Value>{name}</Value></Link></h3>
        <span className="text-sm text-muted">Rank <Value>{rank}</Value> · <Value>{gp}</Value> GP · <Value>{mandal}</Value> mandal</span>
        <span className="flex flex-wrap items-center gap-2"><AccessBadge access={access} /><Link className="btn" to={`/?selected=${encodeURIComponent(`habitations:${id}`)}`} aria-label={`Show ${name ?? id} on the map`}>Map</Link></span>
      </div>
      <div className="min-w-0">
        <p>{isApproved ? 'Score' : 'Draft score'}: <strong><Value>{score}</Value></strong>{score !== null && ' of 100'} · Confidence: <strong><Value>{confidence}</Value></strong></p>
        {missing.length > 0 && <p className="text-sm">Not recorded: {missing.join(', ')}</p>}
        {fault && <p className="font-medium text-halted">{fault}</p>}
        <dl className="mt-2 grid grid-cols-2 gap-x-4 gap-y-2 md:grid-cols-4">
          <Reason name={FACTORS.distance} points={distance.points}><Straight metres={distance.straightMetres} /></Reason>
          <Reason name={FACTORS.doli} points={doli.points}><Value>{doli.status}</Value></Reason>
          <Reason name={FACTORS.households} points={households.points}><Value>{households.count}</Value></Reason>
          <Reason name={FACTORS.facilities} points={facilities.points}>PHC: <Straight metres={facilities.phcMetres} /><br />School: <Straight metres={facilities.schoolMetres} /></Reason>
        </dl>
      </div>
    </li>
  )
}
