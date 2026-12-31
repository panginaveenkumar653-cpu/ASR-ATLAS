import { useState } from 'react'
import { apiDownload } from '../api/client.js'
import { describeError } from '../api/errors.js'

// Saves the file only if it holds the same number of records as the list.
export default function ExportButton({ path, fileName, total }) {
  const [state, setState] = useState({ step: 'idle' })

  async function download() {
    setState({ step: 'busy' })
    try {
      const file = await apiDownload(path)
      if (file.total !== total) {
        setState({ step: 'failed', text: `Not saved: the export has ${file.total.toLocaleString('en-IN')} records but the list has ${total.toLocaleString('en-IN')}. Reload the page and try again.` })
        return
      }
      const link = document.createElement('a')
      link.href = URL.createObjectURL(file.blob)
      link.download = fileName
      link.click()
      setTimeout(() => URL.revokeObjectURL(link.href), 1000)
      setState({ step: 'done', text: `✓ Exported ${total.toLocaleString('en-IN')} records.` })
    } catch (error) {
      const { title, message } = describeError(error)
      setState({ step: 'failed', text: `Not saved. ${title}. ${message}` })
    }
  }

  return (
    <div className="export">
      <button type="button" disabled={!total || state.step === 'busy'} onClick={download}>
        {state.step === 'busy' ? 'Preparing…' : 'Export this list (CSV)'}
      </button>
      {state.text && <span role={state.step === 'failed' ? 'alert' : 'status'} className={state.step === 'failed' ? 'inline-error' : undefined}>{state.text}</span>}
    </div>
  )
}
