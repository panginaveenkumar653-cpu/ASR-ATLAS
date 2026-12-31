import type { ReactNode } from 'react'
import { StyleSheet, View } from 'react-native'
import { addDays, dayText, indianDay, numberText, rupeesText, valueText } from '../lib/format'
import { t } from '../strings'
import { Body, Button, Heading, Notice, Screen } from '../ui/kit'
import { Choice, Field } from '../ui/fields'
import { colors } from '../ui/theme'
import { isLower, percentOf } from './form'
import type { StepProps } from './StatusStep'
import type { VoiceField } from '../voice/model'

/** Last week's accepted values are shown beside the questions. They are never filled in as answers. */
export default function DetailsStep({ top, work, form, change, voice, onNext, onBack }: StepProps & { /** The voice notes of a box, with its label. */ voice: (field: VoiceField, label: string) => ReactNode }) {
  const last = work.lastAccepted
  const before = (value: string | null) => (last ? t.report.lastWas(valueText(value)) : undefined)
  const setOwn = (index: number, part: Partial<(typeof form.own)[number]>) => change({ own: form.own.map((row, at) => (at === index ? { ...row, ...part } : row)) })
  const today = indianDay(new Date())
  return (
    <Screen action={<Button title={t.report.toCheck} onPress={onNext} />}>
      {top}
      {!form.nothingChanged && (
        <>
          <Notice>{last ? t.report.lastFrom(dayText(last.reportedAt)) : t.report.noLast}</Notice>
          {work.stages.length > 0
            ? <Choice label={t.report.stage} {...(last && { note: t.report.lastWas(valueText(last.stage)) })} options={work.stages.map((value) => ({ value, text: value }))} value={form.stage} onChange={(stage) => change({ stage })} />
            : <Field label={t.report.stage} note={before(last?.stage ?? null)} value={form.stage} onChange={(stage) => change({ stage })} />}
          <Field label={t.report.progress} keyboard="decimal-pad" note={before(last?.progressPercent == null ? null : `${last.progressPercent}%`)} value={form.progress} onChange={(progress) => change({ progress })} problem={form.progress.trim() !== '' && percentOf(form.progress) === null && t.report.problems.progress} />
          {percentOf(form.progress) === 100 && <Notice>{t.report.handoverPending}</Notice>}
          {isLower(form, work) && <Field label={t.report.progressExplanation} note={t.report.isLower} value={form.progressExplanation} onChange={(progressExplanation) => change({ progressExplanation })} isLong />}
          <Heading>{t.report.quantities}</Heading>
          <Body>{t.report.leaveEmpty}</Body>
          {work.quantityItems.map(({ item, planned, unit }) => {
            const old = last?.quantities.find((row) => row.item === item)
            return <Field key={item} label={`${item} (${valueText(unit)})`} keyboard="decimal-pad" note={[t.report.planned(numberText(planned)), last && t.report.lastWas(numberText(old?.done ?? null))].filter(Boolean).join('. ')} value={form.done[item] ?? ''} onChange={(value) => change({ done: { ...form.done, [item]: value } })} />
          })}
          {form.own.map((row, index) => (
            <View key={index} style={styles.own}>
              <Field label={t.report.ownItem(index + 1)} value={row.item} onChange={(item) => setOwn(index, { item })} />
              <Field label={t.report.ownDone(index + 1)} keyboard="decimal-pad" value={row.done} onChange={(done) => setOwn(index, { done })} />
              <Field label={t.report.ownUnit(index + 1)} value={row.unit} onChange={(unit) => setOwn(index, { unit })} />
              <Button plain title={t.report.removeOwn(index + 1)} onPress={() => change({ own: form.own.filter((_, at) => at !== index) })} />
            </View>
          ))}
          <Button plain title={t.report.addOwn} onPress={() => change({ own: [...form.own, { item: '', unit: '', done: '' }] })} />
          <Field label={t.report.expenditure} keyboard="decimal-pad" note={[t.report.expenditureNote, before(last?.expenditure == null ? null : rupeesText(last.expenditure))].filter(Boolean).join(' ')} value={form.expenditure} onChange={(expenditure) => change({ expenditure })} />
          <Field label={t.report.workDone} note={before(last?.workDone ?? null)} value={form.workDone} onChange={(workDone) => change({ workDone })} isLong />
          {voice('workDone', t.report.workDone)}
          <Field label={t.report.bottleneck} note={before(last?.bottleneck ?? null)} value={form.bottleneck} onChange={(bottleneck) => change({ bottleneck })} isLong />
          {form.bottleneck === '' && <Button plain title={t.report.noBottleneck} onPress={() => change({ bottleneck: t.report.none })} />}
          {voice('bottleneck', t.report.bottleneck)}
        </>
      )}
      <Field label={t.report.nextAction} note={before(last?.nextAction ?? null)} value={form.nextAction} onChange={(nextAction) => change({ nextAction })} isLong />
      {voice('nextAction', t.report.nextAction)}
      <Heading>{t.report.nextVisitDate}</Heading>
      <Body strong>{form.nextVisitDate ? dayText(form.nextVisitDate) : t.report.notChosen}</Body>
      <View style={styles.days}>
        {[1, 3, 7, 14].map((days) => <Button key={days} plain title={t.report.inDays(days)} onPress={() => change({ nextVisitDate: addDays(today, days) })} />)}
        {form.nextVisitDate !== '' && (
          <>
            <Button plain title={t.report.dayEarlier} disabled={form.nextVisitDate <= today} onPress={() => change({ nextVisitDate: addDays(form.nextVisitDate, -1) })} />
            <Button plain title={t.report.dayLater} onPress={() => change({ nextVisitDate: addDays(form.nextVisitDate, 1) })} />
          </>
        )}
      </View>
      <Button plain title={t.back} onPress={onBack} />
    </Screen>
  )
}
const styles = StyleSheet.create({
  own: { gap: 8, borderLeftWidth: 4, borderColor: colors.line, paddingLeft: 12 },
  days: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
})
