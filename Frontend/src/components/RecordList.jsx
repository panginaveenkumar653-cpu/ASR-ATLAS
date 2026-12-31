import { useSearchParams } from 'react-router'
import DataTable, { PAGE_SIZES } from './DataTable.jsx'
import { EmptyState, ErrorState, Loading } from './States.jsx'

// Page and page size live in the URL, so a link or refresh opens the same rows.
// `prefix` keeps two lists on one page apart, for example "photosPage".
export function usePaging(prefix = '') {
  const pageKey = prefix ? `${prefix}Page` : 'page'
  const sizeKey = prefix ? `${prefix}PageSize` : 'pageSize'
  const [params, setParams] = useSearchParams()
  const askedPage = Number(params.get(pageKey))
  const askedSize = Number(params.get(sizeKey))
  const page = Number.isSafeInteger(askedPage) && askedPage > 0 ? askedPage : 1
  const pageSize = PAGE_SIZES.includes(askedSize) ? askedSize : PAGE_SIZES[0]
  // Change only the paging values, so any filters in the URL stay.
  const change = (values) => setParams((current) => {
    const next = new URLSearchParams(current)
    Object.entries(values).forEach(([name, value]) => next.set(name, value))
    return next
  })
  return {
    page,
    pageSize,
    query: `page=${page}&pageSize=${pageSize}`,
    setPage: (next) => change({ [pageKey]: next, [sizeKey]: pageSize }),
    setPageSize: (next) => change({ [pageKey]: 1, [sizeKey]: next }),
  }
}

// `request` comes from useApi. `summaryCount` is the number the user clicked.
export default function RecordList({ caption, columns, request, paging, summaryCount, stacked }) {
  if (request.status === 'loading') return <Loading label="Loading records" />
  if (request.status === 'error') return <ErrorState error={request.error} onRetry={request.reload} />

  const { rows, total } = request.data
  const countsDiffer = Number.isInteger(summaryCount) && summaryCount !== total

  return (
    <>
      {countsDiffer && (
        <p className="notice notice-warning" role="alert">
          Counts do not match: the summary says {summaryCount.toLocaleString('en-IN')}, but this list
          has {total.toLocaleString('en-IN')}. Report this to the data team.
        </p>
      )}
      {total === 0 && <EmptyState title="No records"><p>The server found no records in this list.</p></EmptyState>}
      {total > 0 && rows.length === 0 && (
        <EmptyState title="Nothing on this page">
          <button type="button" onClick={() => paging.setPage(1)}>Go to page 1</button>
        </EmptyState>
      )}
      {total > 0 && rows.length > 0 && (
        <DataTable
          stacked={stacked} caption={caption} columns={columns} rows={rows} total={total}
          page={paging.page} pageSize={paging.pageSize}
          onPageChange={paging.setPage} onPageSizeChange={paging.setPageSize}
        />
      )}
    </>
  )
}
