// THE filter object. Summary, map, list and export all use filterQuery() below,
// so they cannot be asked for different things.
export const SELECT_FILTERS = [
  { key: 'mandal', label: 'Mandal' },
  { key: 'gp', label: 'Gram panchayat' },
  { key: 'department', label: 'Department' },
  { key: 'workType', label: 'Work type' },
  { key: 'grant', label: 'Grant' },
  { key: 'year', label: 'Year' },
  { key: 'contractor', label: 'Contractor' },
  { key: 'officer', label: 'Officer' },
  { key: 'status', label: 'Work status' },
  { key: 'access', label: 'Road access' },
  { key: 'doli', label: 'Doli status' },
]
export const FLAG_FILTERS = [
  { key: 'noLinkedWork', label: 'No linked work' },
  { key: 'noRoadWork', label: 'No road work' },
]

export function readFilters(params) {
  const filters = {}
  for (const { key } of SELECT_FILTERS) if (params.get(key)) filters[key] = params.get(key)
  for (const { key } of FLAG_FILTERS) if (params.get(key) === 'true') filters[key] = 'true'
  return filters
}

export const filterQuery = (filters) => new URLSearchParams(filters).toString()

export const joinQuery = (...parts) => parts.filter(Boolean).join('&')

// The chosen filters in words, for example "Mandal: Paderu; No road work".
export function filterText(filters, options) {
  const chosen = SELECT_FILTERS.filter(({ key }) => filters[key]).map(({ key, label }) => {
    if (filters[key] === '_none') return `${label}: Not recorded`
    return `${label}: ${options?.filters[key]?.find(({ value }) => value === filters[key])?.label ?? filters[key]}`
  })
  return [...chosen, ...FLAG_FILTERS.filter(({ key }) => filters[key]).map(({ label }) => label)].join('; ')
}
