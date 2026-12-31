import { Component, useId, useState, type ReactNode } from 'react'
import { formatNumber } from '../lib/format'
import { ErrorState, Skeleton } from './States'

/** Catches a fault while drawing, so that one section cannot blank the page. */
class Guard extends Component<{ children: ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: null }
  static getDerivedStateFromError(error: unknown) { return { error: error ?? new Error('Unknown') } }
  override render() {
    return this.state.error ? <ErrorState error={this.state.error} onRetry={() => this.setState({ error: null })} /> : this.props.children
  }
}

interface SectionProps<T> {
  title: string
  result: { data: T | null | undefined; error: unknown; retry: () => void }
  children: (data: T) => ReactNode
}

/** A section loads, fails and retries by itself. */
export function Section<T>({ title, result, children }: SectionProps<T>) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="border-t border-line py-4">
      <h2 id={id} className="mb-2">{title}</h2>
      <Guard>
        {result.data !== null && result.data !== undefined ? <>{Boolean(result.error) && <StaleNote onRetry={result.retry} />}<Drawn draw={() => children(result.data as T)} /></>
          : result.error ? <ErrorState error={result.error} onRetry={result.retry} /> : <Skeleton label={`Loading ${title.toLowerCase()}`} />}
      </Guard>
    </section>
  )
}
/** Loaded before, but asking again failed. The old values stay, and the reader is told. */
export const StaleNote = ({ onRetry }: { onRetry: () => void }) => (
  <p role="alert" className="mb-2 font-medium">Could not refresh, so this may be out of date. <button type="button" className="btn" onClick={onRetry}>Retry</button></p>
)
const Drawn = ({ draw }: { draw: () => ReactNode }) => draw() // drawn inside Guard, so Guard sees its faults

/** Shows the first few on screen and all of them on paper. */
export function LongList<T>({ items, first, keyOf, render, label }: { items: readonly T[]; first: number; keyOf: (item: T) => string; render: (item: T) => ReactNode; label: string }) {
  const [showAll, setShowAll] = useState(false)
  return (
    <>
      <ul aria-label={label}>
        {items.map((item, index) => (
          <li key={keyOf(item)} className={`break-inside-avoid border-b border-line py-2.5 ${index >= first && !showAll ? 'hidden print:block' : ''}`}>{render(item)}</li>
        ))}
      </ul>
      {items.length > first && (
        <button type="button" className="btn mt-2" aria-expanded={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? `Show the first ${first}` : `Show all ${formatNumber(items.length)}`}</button>
      )}
    </>
  )
}

/** Label and value pairs that wrap to the space there is. */
export const Facts = ({ items }: { items: readonly (readonly [label: string, value: ReactNode])[] }) => (
  <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
    {items.map(([label, value]) => <div key={label}><dt className="inline text-muted">{label}: </dt><dd className="inline">{value}</dd></div>)}
  </dl>
)
