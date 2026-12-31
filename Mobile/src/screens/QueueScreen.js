import { Body, Button, Card, Heading, Notice, Title, timeText, workTitle } from '../ui.js'

const LABELS = { pending: '↻ Pending sync', blocked: '! Not accepted by the server', sent: '✓ Received by the server' }

export default function QueueScreen({ reports, works, busy, message, onSync, onBack }) {
  const waiting = reports.some((report) => report.status !== 'sent')
  const nameOf = (id) => {
    const work = works?.works.find((item) => item.stableId === id)
    return work ? workTitle(work) : `Work ${id}`
  }
  return (
    <>
      <Button plain title="Back to my works" onPress={onBack} />
      <Title>Reports on this phone</Title>
      <Body>A report and its photo stay here until the server confirms both.</Body>
      <Button title={busy ? 'Sending…' : 'Sync now'} disabled={busy || !waiting} onPress={onSync} />
      {message ? <Notice problem={message.problem}>{message.text}</Notice> : null}
      {reports.length === 0 ? <Notice>No reports yet.</Notice> : null}
      {reports.map((report) => (
        <Card key={report.id}>
          <Heading>{LABELS[report.status]}</Heading>
          <Body>{nameOf(report.workId)}</Body>
          <Body>Recorded: {timeText(report.recordedAt)}</Body>
          {report.payload.isBaseline ? <Body>Baseline photo</Body> : null}
          {report.payload.isTest ? <Body>TEST ENTRY</Body> : null}
          {report.status !== 'sent' && report.lastError ? <Body>Last try: {report.lastError} Tries: {report.attempts}</Body> : null}
          {report.status === 'sent' ? <Body>Confirmed: {timeText(report.confirmedAt)}</Body> : null}
          <Body>Report number: {report.id}</Body>
        </Card>
      ))}
    </>
  )
}
