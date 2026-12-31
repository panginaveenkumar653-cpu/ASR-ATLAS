// The table only draws the rows it is given. The server does the paging.
export const PAGE_SIZES = [25, 50, 100]

// `stacked`: on a phone each row becomes a card with its column names.
export default function DataTable({ caption, columns, rows, total, page, pageSize, onPageChange, onPageSizeChange, stacked }) {
  const lastPage = Math.max(1, Math.ceil(total / pageSize))
  const first = (page - 1) * pageSize + 1
  const number = (value) => value.toLocaleString('en-IN')

  return (
    <>
      <div className="table-scroll" tabIndex={0} role="region" aria-label={caption}>
        <table className={stacked ? 'stacked' : undefined}>
          <caption className="visually-hidden">{caption}</caption>
          <thead>
            <tr>{columns.map((column) => <th key={column.key} scope="col">{column.header}</th>)}</tr>
          </thead>
          <tbody>
            {rows.map((row, index) => (
              <tr key={`${row.stableId}-${index}`} className={row.isTest === true ? 'test-row' : undefined}>
                {columns.map((column) => <td key={column.key} data-label={column.header}>{column.render(row)}</td>)}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pager">
        <span>Rows {number(first)} to {number(first + rows.length - 1)} of {number(total)}</span>
        <label>
          Rows per page{' '}
          <select value={pageSize} onChange={(event) => onPageSizeChange(Number(event.target.value))}>
            {PAGE_SIZES.map((size) => <option key={size}>{size}</option>)}
          </select>
        </label>
        <button type="button" disabled={page <= 1} onClick={() => onPageChange(page - 1)}>Previous</button>
        <span>Page {number(page)} of {number(lastPage)}</span>
        <button type="button" disabled={page >= lastPage} onClick={() => onPageChange(page + 1)}>Next</button>
      </div>
    </>
  )
}
