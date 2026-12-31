import type { ReactNode } from 'react'
import { formatNumber } from '../lib/format'
import { EmptyState } from './States'

export interface Column<Row> {
  key: string
  header: string
  render: (row: Row) => ReactNode
  align?: 'right'
}

interface DataTableProps<Row> {
  caption: string
  columns: readonly Column<Row>[]
  rows: readonly Row[]
  rowKey: (row: Row) => string
  /** The API's total for this filter, not the number of rows loaded so far. */
  total: number
  /** Present while the API has a next page. */
  onLoadMore?: (() => void) | undefined
  isLoadingMore?: boolean
}

export default function DataTable<Row>({ caption, columns, rows, rowKey, total, onLoadMore, isLoadingMore = false }: DataTableProps<Row>) {
  if (total === 0) return <EmptyState title="No records">Nothing matches this list.</EmptyState>
  return (
    <div className="min-w-0">
      {/* The table scrolls inside its own box, also with the arrow keys. */}
      <div role="region" aria-label={caption} tabIndex={0} className="relative overflow-x-auto rounded border border-line">
        <table className="w-full border-collapse text-sm">
          <caption className="sr-only">{caption}</caption>
          <thead className="bg-ground">
            <tr>
              {columns.map(({ key, header, align }) => (
                <th key={key} scope="col" className={`px-3 py-2 font-semibold whitespace-nowrap ${align === 'right' ? 'text-right' : 'text-left'}`}>{header}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={rowKey(row)} className="border-t border-line hover:bg-ground">
                {columns.map(({ key, render, align }) => (
                  <td key={key} className={`px-3 py-2 align-top ${align === 'right' ? 'text-right tabular-nums' : ''}`}>{render(row)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-center gap-3">
        <p role="status">Showing {formatNumber(rows.length)} of {formatNumber(total)}</p>
        {onLoadMore && <button type="button" className="btn" disabled={isLoadingMore} onClick={onLoadMore}>{isLoadingMore ? 'Loading…' : 'Show more'}</button>}
      </div>
    </div>
  )
}
