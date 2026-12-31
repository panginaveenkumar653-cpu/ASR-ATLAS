import { useEffect, useRef } from 'react'
import { formatNumber } from '../../lib/format'
import { keyOf, type AtlasRecord } from './model'
import { RecordRow } from './RecordParts'

/** Shown when a click hits several records that lie over each other. */
export default function Chooser({ records, onChoose, onClose }: { records: readonly AtlasRecord[]; onChoose: (key: string) => void; onClose: () => void }) {
  const box = useRef<HTMLElement>(null)
  useEffect(() => { box.current?.querySelector('button')?.focus() }, [records])
  return (
    <section ref={box} aria-label="Records at this place" className="w-full max-w-xs rounded border border-field bg-white" onKeyDown={(event) => { if (event.key === 'Escape') onClose() }}>
      <div className="flex items-center justify-between pl-3">
        <h2 className="text-sm">{formatNumber(records.length)} records here. Choose one:</h2>
        <button type="button" className="min-h-11 px-3 underline" onClick={onClose}>Close</button>
      </div>
      <ul className="max-h-56 overflow-y-auto border-t border-line">
        {records.map((record) => <li key={keyOf(record)}><RecordRow record={record} isSelected={false} onSelect={() => onChoose(keyOf(record))} /></li>)}
      </ul>
    </section>
  )
}
