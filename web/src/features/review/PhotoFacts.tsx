import { lazy, Suspense, useMemo, useState, type ReactNode } from 'react'
import Icon from '../../components/Icon'
import { Skeleton } from '../../components/States'
import Value, { DateText, Distance } from '../../components/Value'
import { formatDate, formatDistance } from '../../lib/format'
import type { LayerData } from '../atlas/MapView'
import { keyOf, LAYERS, type AtlasFeature } from '../atlas/model'
import type { PhotoCheck, Review, ReviewPhoto } from './model'

const MapView = lazy(() => import('../atlas/MapView'))

/** What a check found, in plain words. None of them is a verdict. */
export function checkText({ kind, match }: PhotoCheck, photo: Pick<ReviewPhoto, 'distanceMetres'>, workId: string): { title: string; text: string; isExpected: boolean } {
  const isOtherWork = Boolean(match?.workId && match.workId !== workId)
  const other = match && `${isOtherWork ? `a photo of another work, ${match.workName ?? 'name not recorded'},` : 'a photo of this work'} dated ${(match.takenAt && formatDate(match.takenAt)) ?? 'not recorded'}`
  switch (kind) {
    case 'exact_duplicate': return { title: 'Exact duplicate', text: `This is the same file as ${other ?? 'an earlier photo'}. It may be an old photo sent again.`, isExpected: false }
    case 'very_similar': return match && !match.isSameWeek && !isOtherWork
      ? { title: 'Similar to another week', text: `Close to ${other}. This is expected from the same viewpoint. Look at what changed.`, isExpected: true }
      : { title: 'Very similar', text: `Close to ${other ?? 'another photo'}. Check that it was taken for this report.`, isExpected: false }
    case 'wrong_side': return { title: 'Maybe the wrong side', text: 'It may show another side than this viewpoint.', isExpected: false }
    case 'blurred': return { title: 'Blurred', text: 'Details may be hard to see.', isExpected: false }
    case 'dark': return { title: 'Dark', text: 'Details may be hard to see.', isExpected: false }
    case 'far_from_site': return { title: 'Far from the site', text: photo.distanceMetres === null ? 'The distance is not recorded.' : `Taken ${formatDistance(photo.distanceMetres)} away. GPS can be wrong near hills and trees.`, isExpected: false }
  }
}

export function Checks({ photo, workId }: { photo: ReviewPhoto; workId: string }) {
  if (photo.checks === null) return <p>Automatic photo checks: <Value>{null}</Value></p>
  if (photo.checks.length === 0) return <p><Icon name="check" className="inline text-brand" /> The automatic photo checks found nothing to look at.</p>
  return (
    <ul aria-label="Photo checks" className="grid gap-1">
      {photo.checks.map((check, index) => {
        const { title, text, isExpected } = checkText(check, photo, workId)
        return (
          <li key={`${check.kind}-${index}`} className="flex gap-2">
            <Icon name={isExpected ? 'question' : 'warning'} className={`mt-1 ${isExpected ? 'text-in-progress' : 'text-suspected'}`} />
            <span><strong>For review: {title}.</strong> {text}</span>
          </li>
        )
      })}
    </ul>
  )
}

export function PhotoFacts({ work, viewpoint, now, before }: { work: Review['work']; viewpoint: string | null; now: ReviewPhoto | null; before: ReviewPhoto | null }) {
  const rows: [label: string, value: (photo: ReviewPhoto) => ReactNode][] = [
    ['Taken by', ({ takenBy }) => <Value>{takenBy}</Value>],
    ['Device time', ({ takenAt }) => <Wrapping value={takenAt} />],
    ['Sync time', ({ syncedAt }) => <Wrapping value={syncedAt} />],
    ['GPS', ({ location }) => (location ? <>{location.latitude.toFixed(5)}, {location.longitude.toFixed(5)}</> : <Value>{null}</Value>)],
    ['GPS accuracy', ({ accuracyMetres }) => (accuracyMetres === null ? <Value>{null}</Value> : <>within <Distance metres={accuracyMetres} /></>)],
    [work.layer === 'roads' ? 'Distance from the nearest part of the road' : 'Distance from the building', ({ distanceMetres }) => <Distance metres={distanceMetres} />],
  ]
  return (
    <table className="w-full table-fixed text-sm [&_td]:py-1.5 [&_td]:pr-2 [&_td]:align-top [&_td]:break-words [&_th]:py-1.5 [&_th]:pr-2 [&_th]:text-left [&_th]:align-top">
      <caption className="mb-1 text-left">Photo details, viewpoint: <strong><Value>{viewpoint}</Value></strong></caption>
      <thead><tr className="border-b border-line"><th scope="col"><span className="sr-only">Detail</span></th><th scope="col">Last accepted</th><th scope="col">This week</th></tr></thead>
      <tbody>
        {rows.map(([label, value]) => (
          <tr key={label} className="border-b border-line"><th scope="row" className="font-normal text-muted">{label}</th><td>{before ? value(before) : 'No photo'}</td><td>{now ? value(now) : 'No photo'}</td></tr>
        ))}
      </tbody>
    </table>
  )
}
const Wrapping = ({ value }: { value: string | null }) => <span className="[&_time]:whitespace-normal"><DateText value={value} withTime /></span>

/** Where this week's photo was taken, with its accuracy, beside the building or road. */
export function PhotoMap({ work, photo }: { work: Review['work']; photo: ReviewPhoto | null }) {
  const [problem, setProblem] = useState<string | null>(null)
  const { data, features, own, place, circle } = useMemo(() => mapOf(work, photo), [work, photo])
  if (!own && !place) return <p>No map: neither the photo nor the work has a recorded location.</p>
  return (
    <div>
      <div className="h-64 overflow-hidden rounded border border-line">
        <Suspense fallback={<Skeleton label="Loading map" />}>
          <MapView data={data} layers={LAYERS} features={features} selected={own} place={place} circle={circle} fitKey={work.id} isComplete={false} freeSpace="all" onPick={ignore} onProblem={setProblem} />
        </Suspense>
      </div>
      {!place && <p className="text-sm">This week’s photo has no recorded location. Only the work is shown.</p>}
      {!own && <p className="text-sm">The work has no recorded location. Only the photo is shown.</p>}
      {circle && <p className="text-sm text-muted">The dashed circle is the GPS accuracy.</p>}
      {problem && <p className="text-sm text-muted">{problem}</p>}
    </div>
  )
}
const ignore = () => {}

function mapOf(work: Review['work'], photo: ReviewPhoto | null) {
  const own: AtlasFeature | null = work.geometry && {
    type: 'Feature', geometry: work.geometry,
    properties: { layer: work.layer, id: work.id, name: work.name, type: work.type, villages: work.villages, gp: null, mandal: work.mandal, status: work.status, sourceStatus: null, access: null, workId: work.id },
  }
  const data: LayerData = { habitations: null, roads: null, structures: null }
  if (own) data[work.layer] = { type: 'FeatureCollection', features: [own] }
  const location = photo?.location ?? null
  const [longitude, latitude] = work.geometry?.type === 'Point' ? work.geometry.coordinates : []
  const near = photo?.nearestPoint ?? (longitude !== undefined && latitude !== undefined ? { longitude, latitude } : null)
  return {
    own, data, features: new Map(own ? [[keyOf(own.properties), own]] : []),
    place: location && { name: 'Photo taken here', location, near },
    circle: location && photo?.accuracyMetres ? { centre: location, km: photo.accuracyMetres / 1000 } : null,
  }
}
