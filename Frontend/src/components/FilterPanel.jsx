import { describeError } from '../api/errors.js'
import { FLAG_FILTERS, SELECT_FILTERS } from '../config/filters.js'

function FilterSelect({ filter, options, selected, onChange }) {
  const known = options?.some((option) => option.value === selected)
  const noData = options?.length === 0
  return (
    <label>
      {filter.label}
      <select value={selected ?? ''} disabled={!selected && !options?.length} onChange={(event) => onChange(event.target.value)}>
        <option value="">{noData ? 'Not recorded' : options ? 'All' : 'Not available'}</option>
        {/* Keep a value from the URL visible even if it is not in the list. */}
        {selected && !known && <option value={selected}>{selected} (not in list)</option>}
        {options?.map((option) => (
          <option key={option.value} value={option.value}>{option.label ?? 'Not recorded'}</option>
        ))}
      </select>
    </label>
  )
}

// `request` holds the choices from the server. A field with no data says "Not recorded".
export default function FilterPanel({ filters, request, onChange, onClear }) {
  function optionsFor(key) {
    const options = request.data?.filters[key]
    if (key !== 'gp' || !filters.mandal) return options
    return options?.filter((option) => option.mandal === filters.mandal)
  }

  return (
    <section className="filters" aria-label="Filters">
      <h2>Filters</h2>
      {request.status === 'loading' && <p role="status">Loading choices…</p>}
      {request.status === 'error' && (
        <p role="alert">Filter choices not available. {describeError(request.error).title}.{' '}
          <button type="button" onClick={request.reload}>Try again</button>
        </p>
      )}
      <div className="filter-grid">
        {SELECT_FILTERS.map((filter) => (
          <FilterSelect
            key={filter.key} filter={filter} options={optionsFor(filter.key)} selected={filters[filter.key]}
            // A GP belongs to one mandal, so changing the mandal clears the GP.
            onChange={(value) => onChange({ [filter.key]: value, ...(filter.key === 'mandal' && { gp: '' }) })}
          />
        ))}
        {FLAG_FILTERS.map(({ key, label }) => (
          <label key={key} className="check">
            <input type="checkbox" checked={filters[key] === 'true'} onChange={(event) => onChange({ [key]: event.target.checked ? 'true' : '' })} />
            {label}
          </label>
        ))}
      </div>
      <button type="button" disabled={Object.keys(filters).length === 0} onClick={onClear}>Clear all filters</button>
    </section>
  )
}
