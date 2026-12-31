import { useId } from 'react'

export interface Filter {
  name: string
  label: string
  /** null while the choices are loading or missing. A label of null means the value is not recorded. */
  options: readonly { value: string; label: string | null }[] | null
}

interface FilterBarProps {
  filters: readonly Filter[]
  /** Yes-or-no filters. On means the value "true". */
  flags?: readonly { name: string; label: string }[]
  values: Readonly<Record<string, string | undefined>>
  onChange: (name: string, value: string | null) => void
  onClear: () => void
}

/** Shows filters and reports changes. The page keeps the values in its address, so a link opens the same view. */
export default function FilterBar({ filters, flags = [], values, onChange, onClear }: FilterBarProps) {
  const id = useId()
  const active = [...filters, ...flags].filter(({ name }) => values[name]).length
  return (
    <section aria-label="Filters" className="flex flex-wrap items-end gap-x-3 gap-y-2 border-y border-line py-2">
      {filters.map(({ name, label, options }) => {
        const selected = values[name] ?? ''
        const isKnown = options?.some(({ value }) => value === selected)
        return (
          <div key={name} className="min-w-36 flex-1 lg:max-w-56">
            <label htmlFor={`${id}-${name}`} className="text-sm font-medium">{label}</label>
            <select id={`${id}-${name}`} className="field lg:min-h-9" value={selected} disabled={!options?.length && !selected} onChange={(event) => onChange(name, event.target.value || null)}>
              <option value="">{options === null ? 'Not available' : options.length === 0 ? 'Not recorded' : 'All'}</option>
              {/* A value from the address stays visible even if the list does not have it. */}
              {selected && !isKnown && <option value={selected}>{selected} (not in the list)</option>}
              {options?.map((option) => <option key={option.value} value={option.value}>{option.label ?? 'Not recorded'}</option>)}
            </select>
          </div>
        )
      })}
      {flags.map(({ name, label }) => (
        <label key={name} className="flex min-h-11 items-center gap-2 lg:min-h-9">
          <input type="checkbox" className="size-5 accent-brand" checked={values[name] === 'true'} onChange={(event) => onChange(name, event.target.checked ? 'true' : null)} />
          {label}
        </label>
      ))}
      <button type="button" className="btn lg:min-h-9" disabled={active === 0} onClick={onClear}>Clear filters{active > 0 && ` (${active})`}</button>
    </section>
  )
}
