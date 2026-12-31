import { describeError } from '../../api/errors'
import { formatNumber } from '../../lib/format'
import type { useOpenDamage } from '../damage/model'
import { ACCESS_LOOK, NO_STATUS, STATUS_LOOK, type Look } from './mapLook'
import { LAYER_LABELS, LAYERS, type Layer } from './model'

const statuses = [...Object.values(STATUS_LOOK), NO_STATUS]
const DASHES: Record<string, string> = { Halted: '9 6', 'Not started': '0.1 8' }

function Key({ layer, look }: { layer: Layer; look: Look }) {
  const colour = `var(--color-${layer !== 'roads' && look === NO_STATUS ? 'not-started' : look.colour})`
  return (
    <li className="flex items-center gap-2">
      <svg aria-hidden="true" viewBox="0 0 32 18" className="h-4.5 w-8 shrink-0">
        {layer === 'roads' && <line x1="3" y1="9" x2="29" y2="9" stroke={colour} strokeWidth="4" strokeDasharray={DASHES[look.label]} strokeLinecap={look.label === 'Halted' ? 'butt' : 'round'} />}
        {layer === 'habitations' && <circle cx="16" cy="9" r="8.5" fill={colour} />}
        {layer === 'structures' && <rect x="8" y="1" width="16" height="16" fill={colour} />}
        {layer !== 'roads' && <text x="16" y="14" textAnchor="middle" fontSize="14" fontWeight="bold" fill="white">{look.symbol}</text>}
      </svg>
      {look.label}
    </li>
  )
}

interface DamageSwitch { isOn: boolean; onChange: (isOn: boolean) => void; result: ReturnType<typeof useOpenDamage> }

function DamageKey({ isOn, onChange, result: { data, error, refetch } }: DamageSwitch) {
  const without = data?.filter(({ geometry }) => !geometry).length ?? 0
  return (
    <div>
      <label className="flex min-h-9 items-center gap-2 font-medium">
        <input type="checkbox" className="size-5 accent-brand" checked={isOn} onChange={() => onChange(!isOn)} />
        <svg aria-hidden="true" viewBox="0 0 32 18" className="h-4.5 w-8 shrink-0"><line x1="5" y1="9" x2="27" y2="9" stroke="var(--color-halted)" strokeWidth="9" strokeLinecap="round" /><line x1="5" y1="9" x2="27" y2="9" stroke="white" strokeWidth="3.5" strokeDasharray="5 4" /></svg>
        Open road damage{isOn && data && `: ${formatNumber(data.length)}`}
      </label>
      {isOn && without > 0 && <p>{formatNumber(without)} not on the map</p>}
      {isOn && error && !data && <p role="alert">Damage not loaded. {describeError(error).title}. <button type="button" className="btn" onClick={() => void refetch()}>Retry</button></p>}
    </div>
  )
}

/** Layer switches, with the meaning of each layer that is on. */
export default function Legend({ isOpen, onToggle, layers, onChange, damage }: { isOpen: boolean; onToggle: () => void; layers: readonly Layer[]; onChange: (layers: readonly Layer[]) => void; damage: DamageSwitch }) {
  return (
    <section aria-label="Layers and legend" className="absolute top-2 left-2 z-1 flex max-h-[calc(100%-4rem)] max-w-64 flex-col rounded border border-field bg-white text-sm">
      <button type="button" className="min-h-11 px-3 text-left font-semibold" aria-expanded={isOpen} onClick={onToggle}>
        <span aria-hidden="true">{isOpen ? '▾' : '▸'}</span> Layers and legend
      </button>
      {isOpen && (
        <div className="overflow-y-auto px-3 pb-2" tabIndex={0} role="group" aria-label="Layers">
          {LAYERS.map((layer) => {
            const isOn = layers.includes(layer)
            return (
              <div key={layer}>
                <label className="flex min-h-9 items-center gap-2 font-medium">
                  {/* One layer always stays on, because a view of nothing has no total. */}
                  <input type="checkbox" className="size-5 accent-brand" checked={isOn} disabled={isOn && layers.length === 1}
                    onChange={() => onChange(LAYERS.filter((item) => (item === layer ? !isOn : layers.includes(item))))} />
                  {LAYER_LABELS[layer]}
                </label>
                {isOn && <ul className="mb-1 grid gap-0.5">{(layer === 'habitations' ? Object.values(ACCESS_LOOK) : statuses).map((look) => <Key key={look.label} layer={layer} look={look} />)}</ul>}
              </div>
            )
          })}
          {layers.includes('roads') && <DamageKey {...damage} />}
        </div>
      )}
    </section>
  )
}
