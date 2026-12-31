import { Body, Button, Card, Heading, Notice, Title, dayText, timeText, valueText, workTitle } from '../ui.js'

export default function WorksScreen({ user, works, reports, busy, message, onOpen, onQueue, onRefresh, onSignOut }) {
  const waiting = reports.filter((report) => report.status !== 'sent')
  return (
    <>
      <Title>My works</Title>
      <Body>{valueText(user.name)}</Body>
      <Button plain title={waiting.length > 0 ? `Pending sync: ${waiting.length}` : 'Reports on this phone'} onPress={onQueue} />
      <Button plain title={busy ? 'Working…' : 'Sync and update works'} disabled={busy} onPress={onRefresh} />
      {message ? <Notice problem={message.problem}>{message.text}</Notice> : null}
      <Body>Works last updated: {works ? timeText(works.downloadedAt) : 'never. Connect and tap "Sync and update works".'}</Body>
      {works?.works.length === 0 ? <Notice>No works are assigned to you.</Notice> : null}
      {works?.works.map((work) => (
        <Card key={work.stableId}>
          <Heading>{workTitle(work)}</Heading>
          <Body>ID: {work.stableId}</Body>
          <Body>Status: {valueText(work.status)}</Body>
          <Body>Next due date: {dayText(work.nextDueDate)}</Body>
          {work.returnedReports?.length > 0 ? <Notice problem>! Report returned. Open the work to see why.</Notice> : null}
          {waiting.some((report) => report.workId === work.stableId) ? <Notice>A report is waiting to sync.</Notice> : null}
          <Button title="Open work" onPress={() => onOpen(work.stableId)} />
        </Card>
      ))}
      <Button plain title="Sign out" onPress={onSignOut} />
    </>
  )
}
