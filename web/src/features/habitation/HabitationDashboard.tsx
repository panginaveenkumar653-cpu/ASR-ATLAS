import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { ApiError } from '../../api/errors'
import { ErrorState } from '../../components/States'
import Value from '../../components/Value'
import AccessSection from './AccessSection'
import { DISTANCES, facilitiesSchema, readPart, villagesSchema, type Group, type Km, type NearbyItem, type Place } from './model'
import { Section } from '../../components/Section'
import { DistanceNote } from './parts'
import { Facilities, Villages } from './PlacesSections'
import { useHabitation, useNearby, useRoutes, useTimeline } from './queries'
import StatusGraph from './StatusGraph'
import { Timeline } from './Timeline'
import { PeopleList, WorksList } from './WorksSection'

interface HabitationDashboardProps {
  id: string
  km: Km
  onKm: (km: Km) => void
  /** The page heading on the full page, a smaller one beside the atlas map. */
  heading: 'h1' | 'h2'
  actions: ReactNode
  selectedKey: string | null
  onShowWork: (item: NearbyItem) => void
  onShowPlace: (place: Place) => void
  linkToVillage: (id: string) => string
}

/** Everything about one village. Used beside the atlas map and on /habitations/:id. */
export default function HabitationDashboard({ id, km, onKm, heading: Heading, actions, selectedKey, onShowWork, onShowPlace, linkToVillage }: HabitationDashboardProps) {
  const habitation = useHabitation(id)
  const nearby = useNearby(id, km)
  const timeline = useTimeline(id)
  const routes = useRoutes(id)
  const [group, setGroup] = useState<Group | null>(null)
  // Opening the panel in the atlas moves the keyboard there. The full page does this for itself.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { if (Heading === 'h2') title.current?.focus() }, [Heading])

  // Refused or not existing: there is nothing to show about this village at all.
  if (habitation.error instanceof ApiError && ['forbidden', 'notFound'].includes(habitation.error.kind)) {
    return <><div className="mb-3 flex justify-end">{actions}</div><ErrorState error={habitation.error} /></>
  }
  const about = { data: habitation.data, error: habitation.error, retry: () => void habitation.refetch() }
  const works = { data: nearby.data, error: nearby.error, retry: () => void nearby.refetch() }
  const part = <T,>(schema: Parameters<typeof readPart<T>>[0], value: unknown) => (habitation.data ? { ...readPart<T>(schema, value), retry: about.retry } : { data: null, error: about.error, retry: about.retry })

  return (
    <div className="@container">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Heading ref={title} tabIndex={-1} className="text-xl break-words outline-none">{habitation.data ? <Value>{habitation.data.name}</Value> : habitation.error ? 'Village not loaded' : 'Loading village…'}</Heading>
          {habitation.data && <p className="text-muted"><Value>{habitation.data.gp}</Value> GP · <Value>{habitation.data.mandal}</Value> mandal · ID: {habitation.data.id}</p>}
        </div>
        <div className="flex flex-wrap gap-2 print:hidden">{actions}</div>
      </div>

      <Section title="Road access" result={about}>{(data) => <AccessSection habitation={data} />}</Section>

      <section aria-label="Distance" className="border-t border-line py-4 print:hidden">
        <DistanceChoice km={km} onKm={onKm} />
        <DistanceNote />
      </section>

      <Section title={`Status of works within ${km} km`} result={works}>{(data) => <StatusGraph nearby={data} chosen={group} onChoose={setGroup} />}</Section>
      <Section title="Works" result={works}>
        {(data) => <WorksList key={km} items={data.items} group={group} onClearGroup={() => setGroup(null)} selectedKey={selectedKey} onShowOnMap={onShowWork} />}
      </Section>
      <Section title="Who is in charge" result={works}>{(data) => <PeopleList key={km} items={data.items} group={group} />}</Section>
      <Section title="Nearest facilities" result={part(facilitiesSchema, habitation.data?.facilities)}>{(data) => <Facilities facilities={data} routes={{ data: routes.data, error: routes.error, retry: () => void routes.refetch() }} onShow={onShowPlace} />}</Section>
      <Section title="Nearest villages" result={part(villagesSchema, habitation.data?.nearestVillages)}>{(data) => <Villages villages={data} linkTo={linkToVillage} />}</Section>
      <Section title="Engineer visits and photos" result={{ data: timeline.data, error: timeline.error, retry: () => void timeline.refetch() }}>{() => <Timeline timeline={timeline} />}</Section>
    </div>
  )
}

function DistanceChoice({ km, onKm }: Pick<HabitationDashboardProps, 'km' | 'onKm'>) {
  const name = useId()
  return (
    <fieldset>
      <legend className="font-semibold">Show works and buildings within</legend>
      <div className="mt-1 flex flex-wrap gap-2">
        {DISTANCES.map((choice) => (
          <label key={choice} className="flex min-h-11 items-center gap-2 rounded border border-field px-3 has-checked:border-brand has-checked:bg-brand has-checked:text-white">
            <input type="radio" name={name} className="size-4 accent-white" checked={choice === km} onChange={() => onKm(choice)} /> {choice} km
          </label>
        ))}
      </div>
    </fieldset>
  )
}
