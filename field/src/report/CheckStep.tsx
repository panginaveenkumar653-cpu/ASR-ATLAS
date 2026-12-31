import type { ReactNode } from 'react'
import { View } from 'react-native'
import { valueText } from '../lib/format'
import type { Work } from '../round/model'
import type { TakenPhoto } from '../storage/store'
import { t } from '../strings'
import { Body, Button, Heading, Notice, Screen } from '../ui/kit'
import { STEPS, type findProblems, type ReportPayload, type Step } from './form'
import ReportFacts from './ReportFacts'

interface Props { top: ReactNode; work: Work; photos: readonly TakenPhoto[]; /** Voice notes whose text is not confirmed. */ openNotes: number; problems: ReturnType<typeof findProblems>; payload: ReportPayload | null; isSaving: boolean; saveProblem: string | null; onGo: (step: Step) => void; onSave: () => void; onBack: () => void }

export default function CheckStep({ top, work, photos, openNotes, problems, payload, isSaving, saveProblem, onGo, onSave, onBack }: Props) {
  const without = work.viewpoints.filter(({ id }) => !photos.some(({ viewpointId }) => viewpointId === id))
  return (
    <Screen action={<Button title={isSaving ? t.report.saving : t.report.save} disabled={isSaving || problems.length > 0} onPress={onSave} />}>
      {top}
      {saveProblem && <Notice isProblem>{`${t.report.notSaved} ${saveProblem}`}</Notice>}
      {problems.length > 0 && <Heading>{t.report.missing(problems.length)}</Heading>}
      {STEPS.map((step) => {
        const mine = problems.filter((item) => item.step === step)
        return mine.length > 0 && <View key={step}>{mine.map(({ problem }) => <Body key={problem}>{`• ${t.report.problems[problem]}`}</Body>)}<Button plain title={t.report.goTo(t.report.steps[step])} onPress={() => onGo(step)} /></View>
      })}
      {openNotes > 0 && <Notice>{t.voice.notInReport(openNotes)}</Notice>}
      {photos.length > 0 && without.length > 0 && <Notice>{t.report.without(without.map(({ name }) => valueText(name)).join(', '))}</Notice>}
      {photos.some(({ needsReview }) => needsReview) && <Notice>{t.report.locationReview}</Notice>}
      {payload && <ReportFacts payload={payload} />}
      <Button plain title={t.back} onPress={onBack} />
    </Screen>
  )
}
