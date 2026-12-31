import type { QueryKey } from '@tanstack/react-query'
import { useId, useState, type ReactNode } from 'react'
import { describeError } from '../api/errors'
import { useAction } from '../api/useAction'
import ConfirmDialog from './ConfirmDialog'

export interface FieldSpec {
  name: string; label: string; kind: 'text' | 'long' | 'date' | 'choice' | 'number'
  options?: readonly { value: string; label: string }[]; min?: string; max?: string
}
interface ActionFormProps {
  path: string
  /** What to load again afterwards. */
  refresh: readonly QueryKey[]
  openLabel: string
  saveLabel: string
  fields: readonly FieldSpec[]
  /** When given, the officer confirms before anything is sent. */
  confirm?: { title: string; text: (values: Record<string, string>) => ReactNode }
  /** Turns the typed values into the body. Without it they are sent as they are. */
  toBody?: (values: Record<string, string>) => unknown
  /** More inputs, such as photos, and whether they are ready. */
  children?: ReactNode
  isReady?: boolean
  onConflict?: () => void
}

/** A button that opens a short form. Every field is required. The text stays if saving fails. */
export default function ActionForm({ path, refresh, openLabel, saveLabel, fields, confirm, toBody, children, isReady = true, onConflict }: ActionFormProps) {
  const id = useId()
  const [isOpen, setIsOpen] = useState(false)
  const [isAsking, setIsAsking] = useState(false)
  const [values, setValues] = useState<Record<string, string>>({})
  const { mutate, isPending, error, reset } = useAction(path, refresh, onConflict)
  const typed = Object.fromEntries(fields.map(({ name }) => [name, (values[name] ?? '').trim()]))
  const close = () => { setIsOpen(false); setIsAsking(false); setValues({}); reset() }
  const save = () => mutate(toBody ? toBody(typed) : typed, { onSuccess: close, onError: () => setIsAsking(false) })

  if (!isOpen) return <button type="button" className="btn mt-2 print:hidden" onClick={() => setIsOpen(true)}>{openLabel}</button>
  return (
    <form aria-label={openLabel} className="mt-2 grid w-full max-w-xl gap-3 rounded border border-field p-3 print:hidden" onSubmit={(event) => { event.preventDefault(); if (confirm) setIsAsking(true); else save() }}>
      {fields.map(({ name, label, kind, options = [], min, max }) => {
        const shared = { id: `${id}-${name}`, required: true, value: values[name] ?? '', onChange: (event: { target: { value: string } }) => setValues({ ...values, [name]: event.target.value }) }
        return (
          <div key={name} className="grid gap-1">
            <label htmlFor={shared.id} className="font-medium">{label}</label>
            {kind === 'long' ? <textarea {...shared} className="field py-2" rows={3} maxLength={1000} />
              : kind === 'choice' ? <select {...shared} className="field"><option value="">Choose</option>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select>
                : <input {...shared} type={kind} step={kind === 'number' ? 'any' : undefined} className="field" maxLength={200} min={min} max={max} />}
          </div>
        )
      })}
      {children}
      {error && <p role="alert" className="font-medium text-halted">Not saved. {describeError(error).title}. {describeError(error).message}</p>}
      <div className="flex gap-2">
        <button type="submit" className="btn-primary" disabled={isPending || !isReady || Object.values(typed).some((value) => !value)}>{isPending ? 'Saving…' : saveLabel}</button>
        <button type="button" className="btn" disabled={isPending} onClick={close}>Cancel</button>
      </div>
      {confirm && <ConfirmDialog open={isAsking} title={confirm.title} confirmLabel={saveLabel} isBusy={isPending} onConfirm={save} onCancel={() => setIsAsking(false)}>{confirm.text(typed)}</ConfirmDialog>}
    </form>
  )
}
