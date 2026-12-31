import { formatNumber } from '../../lib/format'
import { countsAgree, GROUPS, type Group, type Nearby } from './model'

// A pattern as well as a colour, the same idea as the dashes and dots on the map.
const PATTERNS: Partial<Record<Group, string>> = {
  halted: 'repeating-linear-gradient(135deg, transparent 0 5px, rgb(255 255 255 / .55) 5px 7px)',
  notStarted: 'radial-gradient(circle, rgb(255 255 255 / .75) 1.25px, transparent 1.75px) 0 0 / 7px 7px',
}
const fill = (key: Group, colour: string) => ({ backgroundColor: `var(--color-${colour})`, backgroundImage: PATTERNS[key]?.replace(/ 0 0 \/.*$/, ''), backgroundSize: key === 'notStarted' ? '7px 7px' : undefined })

/** One stacked bar. Each part, and its name below, filters the works list. */
export default function StatusGraph({ nearby, chosen, onChoose }: { nearby: Nearby; chosen: Group | null; onChoose: (group: Group | null) => void }) {
  const { counts, total } = nearby
  if (total === 0) return <p>No works or buildings are recorded within this distance.</p>
  const parts = GROUPS.filter(({ key }) => key !== 'notRecorded' || counts.notRecorded > 0)
  const toggle = (key: Group) => onChoose(chosen === key ? null : key)
  return (
    <div className="break-inside-avoid">
      {/* The bar is for the mouse and the eye. The buttons below say the same for keyboard and screen reader. */}
      <div className="flex h-6 gap-0.5" aria-hidden="true">
        {parts.filter(({ key }) => counts[key] > 0).map(({ key, label, colour }) => (
          <div key={key} data-part={key} title={`${label}: ${formatNumber(counts[key])}`} onClick={() => toggle(key)}
            className={`min-w-1.5 cursor-pointer first:rounded-l last:rounded-r ${chosen && chosen !== key ? 'opacity-35' : ''}`} style={{ flexGrow: counts[key], flexBasis: 0, ...fill(key, colour) }} />
        ))}
      </div>
      <ul className="mt-2 flex flex-wrap gap-x-1" aria-label="Count by status">
        {parts.map(({ key, label, colour }) => (
          <li key={key}>
            <button type="button" aria-pressed={chosen === key} disabled={counts[key] === 0} onClick={() => toggle(key)}
              className={`flex min-h-11 items-center gap-2 rounded border px-2 text-sm hover:enabled:bg-ground ${chosen === key ? 'border-ink' : 'border-transparent'}`}>
              <span aria-hidden="true" className="size-3.5 rounded-xs" style={fill(key, colour)} />
              {label} <strong>{formatNumber(counts[key])}</strong>
            </button>
          </li>
        ))}
      </ul>
      {!countsAgree(nearby) && <p role="alert" className="text-sm font-medium text-halted">The counts from the server do not match the list below. Reload the page, and report it if this stays.</p>}
    </div>
  )
}
