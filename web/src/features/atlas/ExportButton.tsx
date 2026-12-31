import { useMutation } from '@tanstack/react-query'
import { download } from '../../api/client'
import { describeError } from '../../api/errors'
import { formatNumber } from '../../lib/format'

class CountMismatch extends Error {}

/** Saves the file only if it holds as many records as the count on the screen. */
export default function ExportButton({ query, total }: { query: string; total: number }) {
  const { mutate, isPending, error, data } = useMutation({
    mutationFn: async () => {
      const file = await download(`/exports/records?${query}`)
      if (file.total !== total) throw new CountMismatch(`The file has ${formatNumber(file.total)} records, but the count is ${formatNumber(total)}. Reload the page and try again.`)
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file.blob)
      link.download = `asr-atlas-${new Date().toISOString().slice(0, 10)}.csv`
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      return file.total
    },
  })
  const problem = error instanceof CountMismatch ? error.message : error && `${describeError(error).title}. ${describeError(error).message}`
  return (
    <div className="flex flex-wrap items-center gap-x-3">
      <button type="button" className="btn" disabled={isPending || total === 0} onClick={() => mutate()}>{isPending ? 'Preparing…' : 'Export (CSV)'}</button>
      {problem && <p role="alert" className="text-sm text-halted">Not saved. {problem}</p>}
      {data !== undefined && <p role="status" className="text-sm">Exported {formatNumber(data)} records</p>}
    </div>
  )
}
