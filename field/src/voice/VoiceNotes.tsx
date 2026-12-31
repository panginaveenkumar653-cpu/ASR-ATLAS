import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { AppError, describeError } from '../api/errors'
import { timeText } from '../lib/format'
import { t } from '../strings'
import { Field } from '../ui/fields'
import { Body, Button, Notice, Tag } from '../ui/kit'
import { colors } from '../ui/theme'
import { joinText, MOST_LETTERS, MOST_SECONDS, type SavedNote, type VoiceField } from './model'
import { NoMicrophone, type Recorder } from './useRecorder'

export interface NoteActions { edit: (id: string, text: string) => Promise<unknown>; confirm: (id: string, field: VoiceField, text: string) => Promise<unknown>; tryAgain: (id: string) => Promise<unknown>; remove: (id: string) => Promise<unknown> }
interface Props { field: VoiceField; label: string; typed: string; notes: readonly SavedNote[]; recorder: Recorder; actions: NoteActions }

/** Under a text box that stays usable all the time. Speech becomes part of the report only when the engineer confirms the text. */
export default function VoiceNotes({ field, label, typed, notes, recorder: { now, problem, start, finish }, actions }: Props) {
  const error = problem?.field === field ? problem.error : null
  return (
    <View style={styles.all}>
      {now?.field === field
        ? <><Notice isProblem>{`● ${t.voice.recording(now.seconds, MOST_SECONDS)}`}</Notice><Button title={t.voice.stop} onPress={() => void finish()} /></>
        : <Button plain title={t.voice.recordFor(label)} disabled={now !== null} onPress={() => void start(field)} />}
      <Body>{t.voice.help}</Body>
      {error !== null && <Notice isProblem>{error instanceof NoMicrophone ? t.voice.denied : error instanceof AppError ? describeError(error) : t.voice.broken}</Notice>}
      {notes.filter((note) => note.field === field).map((note) => <Note key={note.clientNoteUuid} note={note} typed={typed} actions={actions} />)}
    </View>
  )
}

function Note({ note: { clientNoteUuid: id, field, state, text: found, problem: sending, recordedAt, seconds, serverId }, typed, actions }: { note: SavedNote; typed: string; actions: NoteActions }) {
  const [edited, setEdited] = useState<string | null>(null)
  const [isSure, setIsSure] = useState(false)
  const [isBusy, setIsBusy] = useState(false)
  const [problem, setProblem] = useState<unknown>(null)
  const text = edited ?? found ?? ''
  const isTooLong = joinText(typed, text).length > MOST_LETTERS
  const act = (job: Promise<unknown>) => { setIsBusy(true); setProblem(null); job.catch(setProblem).finally(() => setIsBusy(false)) }
  return (
    <View style={styles.note}>
      <Tag isProblem={state === 'failed'}>{t.voice.states[state]}</Tag>
      <Body>{t.voice.recordedAt(timeText(recordedAt), seconds)}</Body>
      {sending && state !== 'ready' && <Body>{sending.message ? t.reports.serverSaid(sending.message) : sending.kind === 'notFound' ? t.voice.notOffered : t.errors[sending.kind as keyof typeof t.errors] ?? t.errors.unknown}</Body>}
      {problem !== null && <Notice isProblem>{describeError(problem)}</Notice>}
      {state === 'ready' && (
        <>
          <Body strong>{t.voice.check}</Body>
          <Field label={t.voice.text} value={text} isLong problem={isTooLong && t.voice.tooLong} onChange={(next) => { setEdited(next); actions.edit(id, next).catch(setProblem) }} />
          <Button title={t.voice.confirm} disabled={isBusy || isTooLong || !text.trim()} onPress={() => act(actions.confirm(id, field, text))} />
        </>
      )}
      {state === 'failed' && <Body>{t.voice.failedHelp}</Body>}
      {state === 'failed' && serverId === null && <Button plain title={t.voice.tryAgain} disabled={isBusy} onPress={() => act(actions.tryAgain(id))} />}
      <Button plain title={isSure ? t.voice.removeSure : t.voice.remove} disabled={isBusy} onPress={() => (isSure ? act(actions.remove(id)) : setIsSure(true))} />
    </View>
  )
}
const styles = StyleSheet.create({
  all: { gap: 8 },
  note: { gap: 8, borderLeftWidth: 4, borderColor: colors.brand, paddingLeft: 12 },
})
