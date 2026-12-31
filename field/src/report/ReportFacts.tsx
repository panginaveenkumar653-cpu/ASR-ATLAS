import { View } from 'react-native'
import { dayText, numberText, rupeesText, valueText } from '../lib/format'
import { t } from '../strings'
import { Body, Fact, Notice } from '../ui/kit'
import type { ReportPayload } from './form'

/** Exactly what is sent. */
export default function ReportFacts({ payload: p }: { payload: ReportPayload }) {
  return (
    <View>
      <Fact label={t.report.status} value={t.status[p.status]} />
      {p.haltedReason && <Fact label={t.report.haltedReason} value={p.haltedReason} />}
      {p.actionOwner && <Fact label={t.report.actionOwner} value={p.actionOwner} />}
      {p.nothingChanged ? <Fact label={t.report.nothingChanged} value={valueText(p.nothingChangedReason)} /> : (
        <>
          <Fact label={t.report.stage} value={valueText(p.stage)} />
          <Fact label={t.report.progress} value={numberText(p.progressPercent)} />
          {p.progressExplanation && <Fact label={t.report.progressExplanation} value={p.progressExplanation} />}
          {p.progressPercent === 100 && <Notice>{t.report.handoverPending}</Notice>}
          {p.quantities.map(({ item, done, unit }) => <Fact key={item} label={item} value={`${numberText(done)} ${valueText(unit)}`} />)}
          {p.quantities.length === 0 && <Fact label={t.report.quantities} value={t.notRecorded} />}
          <Fact label={t.report.expenditure} value={p.expenditure === null ? t.notRecorded : rupeesText(p.expenditure)} />
          <Fact label={t.report.workDone} value={valueText(p.workDone)} />
          <Fact label={t.report.bottleneck} value={valueText(p.bottleneck)} />
        </>
      )}
      <Fact label={t.report.nextAction} value={valueText(p.nextAction)} />
      <Fact label={t.report.nextVisitDate} value={dayText(p.nextVisitDate)} />
      <Body>{t.report.photoCount(p.clientPhotoUuids.length)}</Body>
    </View>
  )
}
