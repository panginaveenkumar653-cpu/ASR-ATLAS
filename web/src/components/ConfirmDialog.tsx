import { useEffect, useId, useRef, type ReactNode } from 'react'

interface ConfirmDialogProps {
  open: boolean
  title: string
  children: ReactNode
  /** Say what will happen, such as "Return report", not "OK". */
  confirmLabel: string
  isBusy?: boolean
  onConfirm: () => void
  onCancel: () => void
}

/** The browser's own dialog keeps the keyboard inside it, closes on Escape and gives focus back. */
export default function ConfirmDialog({ open, title, children, confirmLabel, isBusy = false, onConfirm, onCancel }: ConfirmDialogProps) {
  const ref = useRef<HTMLDialogElement>(null)
  const titleId = useId()
  useEffect(() => {
    const dialog = ref.current
    if (open && !dialog?.open) dialog?.showModal()
    if (!open && dialog?.open) dialog.close()
  }, [open])

  return (
    <dialog
      ref={ref} aria-labelledby={titleId} className="m-auto w-[min(28rem,calc(100vw-2rem))] rounded border border-field bg-white p-4 text-ink backdrop:bg-ink/50"
      onCancel={(event) => { event.preventDefault(); if (!isBusy) onCancel() }}
    >
      <h2 id={titleId}>{title}</h2>
      <div className="my-3">{children}</div>
      <div className="flex flex-wrap justify-end gap-2">
        <button type="button" className="btn" disabled={isBusy} onClick={onCancel}>Cancel</button>
        <button type="button" className="btn-primary" disabled={isBusy} onClick={onConfirm}>{isBusy ? 'Saving…' : confirmLabel}</button>
      </div>
    </dialog>
  )
}
