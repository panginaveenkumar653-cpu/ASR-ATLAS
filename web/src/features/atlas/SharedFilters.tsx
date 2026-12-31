import { describeError } from '../../api/errors'
import FilterBar, { type Filter } from '../../components/FilterBar'
import { FILTERS, FLAGS, type AtlasView, type Options } from './model'
import type { useOptions } from './queries'
import type { useAtlasView } from './useAtlasView'

/** The same filters, names and address on every screen that uses them. */
export default function SharedFilters({ atlas, options, only }: { /** Only these filters, for a screen where the others mean nothing. */ only?: readonly string[]; atlas: Pick<ReturnType<typeof useAtlasView>, 'view' | 'setFilter' | 'clearFilters'>; options: ReturnType<typeof useOptions> }) {
  return (
    <>
      <FilterBar filters={filterChoices(options.data, atlas.view).filter(({ name }) => only?.includes(name) ?? true)} flags={only ? [] : FLAGS} values={atlas.view.filters} onChange={atlas.setFilter} onClear={atlas.clearFilters} />
      {options.error && !options.data && (
        <p role="alert" className="mt-2">Filter choices not available. {describeError(options.error).title}. <button type="button" className="btn" onClick={() => options.refetch()}>Retry</button></p>
      )}
    </>
  )
}

function filterChoices(options: Options | undefined, view: AtlasView): Filter[] {
  return FILTERS.map(({ name, label }) => {
    let list = options?.[name] ?? null
    if (name === 'gp' && list) {
      // Two mandals may have a GP of the same name, so the mandal is added until one is chosen.
      const mandalName = new Map(options?.mandal?.map(({ value, label: text }) => [value, text]))
      list = view.filters.mandal
        ? list.filter(({ mandal }) => mandal === view.filters.mandal)
        : list.map((gp) => ({ ...gp, label: gp.label && gp.mandal ? `${gp.label} (${mandalName.get(gp.mandal) ?? gp.mandal})` : gp.label }))
    }
    return { name, label, options: list }
  })
}
