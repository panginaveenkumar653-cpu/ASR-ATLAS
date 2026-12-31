import { useState } from 'react'
import { BLANK_FORM, findMistakes } from '../logic/report.js'
import { distanceFlag, distanceMetres } from '../logic/distance.js'
import { Body, Button, Card, Check, Field, Heading, Notice, Title, workTitle } from '../ui.js'

function DistanceNote({ capture, work, limitMetres }) {
  if (!capture.location) return <Notice problem>! No GPS for this report. The reviewer will see this.</Notice>
  const metres = distanceMetres(capture.location, work.geometry)
  if (metres === null) return <Notice>The location of this work is not recorded, so distance was not checked.</Notice>
  const place = work.geometry.type === 'Point' ? 'the building point' : 'the nearest part of the road'
  const far = distanceFlag(metres, capture.location.accuracyMetres, limitMetres) === 'far'
  return <Notice problem={far}>{far ? '! Far from the work: ' : ''}About {Math.round(metres)} m from {place}.{far ? ' You can still save. The reviewer will see this.' : ''}</Notice>
}

export default function ReportScreen({ work, capture, limitMetres, onSave, onCancel }) {
  const [form, setForm] = useState(BLANK_FORM)
  const [mistakes, setMistakes] = useState({})
  const [busy, setBusy] = useState(false)
  const [problem, setProblem] = useState('')
  const change = (values) => setForm((current) => ({ ...current, ...values }))
  const changeRow = (index, values) =>
    change({ quantities: form.quantities.map((row, at) => (at === index ? { ...row, ...values } : row)) })

  async function save() {
    const found = findMistakes(form)
    setMistakes(found)
    if (Object.keys(found).length > 0) return setProblem('Some answers need attention. See the messages above.')
    setBusy(true)
    setProblem('')
    try {
      await onSave(form)
    } catch {
      setProblem('Not saved on the phone. Check free storage and tap Save again.')
      setBusy(false)
    }
  }

  const text = (key, label, props) => (
    <Field label={label} value={form[key]} mistake={mistakes[key]} onChangeText={(value) => change({ [key]: value })} {...props} />
  )

  return (
    <>
      <Title>Weekly report</Title>
      <Body>{workTitle(work)}</Body>
      <DistanceNote capture={capture} work={work} limitMetres={limitMetres} />
      {text('stage', 'Stage of work')}
      {text('progress', 'Progress in percent (0 to 100)', { keyboardType: 'decimal-pad' })}
      {text('expenditure', 'Expenditure so far in rupees (if known)', { keyboardType: 'decimal-pad' })}

      <Heading>Quantities</Heading>
      {form.quantities.map((row, index) => (
        <Card key={index}>
          <Field label="Item" value={row.item} onChangeText={(item) => changeRow(index, { item })} />
          <Field label="Quantity" value={row.quantity} keyboardType="decimal-pad" onChangeText={(quantity) => changeRow(index, { quantity })} />
          <Field label="Unit" value={row.unit} onChangeText={(unit) => changeRow(index, { unit })} />
          <Button plain title="Remove this quantity" onPress={() => change({ quantities: form.quantities.filter((_, at) => at !== index) })} />
        </Card>
      ))}
      {mistakes.quantities ? <Notice problem>{mistakes.quantities}</Notice> : null}
      <Button plain title="Add a quantity" onPress={() => change({ quantities: [...form.quantities, { item: '', quantity: '', unit: '' }] })} />

      <Check label="Nothing changed since the last report" checked={form.nothingChanged} onChange={(nothingChanged) => change({ nothingChanged })} />
      {form.nothingChanged
        ? text('noChangeReason', 'Why nothing changed', { multiline: true })
        : text('workDone', 'Work done', { multiline: true })}
      {text('bottleneck', 'Bottleneck (if any)', { multiline: true })}
      {text('nextAction', 'Next action', { multiline: true })}

      {problem ? <Notice problem>{problem}</Notice> : null}
      <Button title={busy ? 'Saving…' : 'Save on this phone'} disabled={busy} onPress={save} />
      <Button plain title="Discard this report" disabled={busy} onPress={onCancel} />
    </>
  )
}
