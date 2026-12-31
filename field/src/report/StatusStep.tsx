import type { ReactNode } from 'react'
import type { Work } from '../round/model'
import { t } from '../strings'
import { Button, Notice, Screen } from '../ui/kit'
import { Choice, Field, Tick } from '../ui/fields'
import { REPORT_STATUSES, type Form } from './form'

export interface StepProps { top: ReactNode; work: Work; form: Form; change: (part: Partial<Form>) => void; onNext: () => void; onBack: () => void }

export default function StatusStep({ top, work, form, change, onNext, onBack }: StepProps) {
  return (
    <Screen action={<Button title={t.report.next} onPress={onNext} />}>
      {top}
      <Choice label={t.report.status} note={t.report.nowIs(work.status ? t.status[work.status] : t.notRecorded)} options={REPORT_STATUSES.map((value) => ({ value, text: t.status[value] }))} value={form.status} onChange={(status) => change({ status })} />
      <Notice>{t.report.noHandover}</Notice>
      {form.status === 'Halted' && (
        <>
          <Field label={t.report.haltedReason} value={form.haltedReason} onChange={(haltedReason) => change({ haltedReason })} isLong />
          <Field label={t.report.actionOwner} note={t.report.actionOwnerNote} value={form.actionOwner} onChange={(actionOwner) => change({ actionOwner })} />
        </>
      )}
      <Tick label={t.report.nothingChanged} value={form.nothingChanged} onChange={(nothingChanged) => change({ nothingChanged })} />
      {form.nothingChanged && (
        <>
          <Notice>{t.report.stillPhoto}</Notice>
          <Field label={t.report.nothingChangedReason} value={form.nothingChangedReason} onChange={(nothingChangedReason) => change({ nothingChangedReason })} isLong />
        </>
      )}
      <Button plain title={t.back} onPress={onBack} />
    </Screen>
  )
}
