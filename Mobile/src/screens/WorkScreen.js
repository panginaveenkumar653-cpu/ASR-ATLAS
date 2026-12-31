import { Body, Button, Card, Heading, Notice, Title, dayText, timeText, valueText, workTitle } from '../ui.js'

export default function WorkScreen({ work, reports, onCapture, onReportWithoutPhoto, onBack }) {
  // A returned report disappears from this list once its replacement is on the phone.
  const replaced = reports.map((report) => report.payload.replacesReportId)
  const returned = (work.returnedReports ?? []).filter((report) => !replaced.includes(report.reportId))
  return (
    <>
      <Button plain title="Back to my works" onPress={onBack} />
      <Title>{workTitle(work)}</Title>
      <Body>ID: {work.stableId}</Body>
      <Body>Type: {valueText(work.type)}</Body>
      <Body>Village: {valueText(work.villages?.join(', '))}</Body>
      <Body>Status: {valueText(work.status)}</Body>
      <Body>Next due date: {dayText(work.nextDueDate)}</Body>

      {returned.map((report) => {
        const viewpoint = work.viewpoints.find((item) => item.viewpointId === report.viewpointId)
        return (
          <Card key={report.reportId}>
            <Heading>! Returned report</Heading>
            <Body>Reason: {valueText(report.reason)}</Body>
            <Body>Send again by: {dayText(report.deadline)}</Body>
            {viewpoint
              ? <Button title="Take a new photo" onPress={() => onCapture(viewpoint, report.reportId)} />
              : <Body>Choose a viewpoint below, or ask the district office.</Body>}
          </Card>
        )
      })}

      <Heading>Viewpoints</Heading>
      {work.needsWeeklyPhoto === true ? <Body>This work needs a photo every week, even if nothing changed.</Body> : null}
      {work.viewpoints.length === 0 ? <Notice problem>No viewpoints are set for this work. Ask the district office to add them.</Notice> : null}
      {work.viewpoints.map((viewpoint) => (
        <Card key={viewpoint.viewpointId}>
          <Heading>{valueText(viewpoint.name)}</Heading>
          <Body>Where to stand: {valueText(viewpoint.instructions)}</Body>
          <Body>Last photo: {viewpoint.lastPhoto ? timeText(viewpoint.lastPhoto.takenAt) : 'none yet'}</Body>
          <Button title="Take photo and report" onPress={() => onCapture(viewpoint, null)} />
        </Card>
      ))}
      {work.needsWeeklyPhoto === false ? <Button plain title="Report without a photo" onPress={onReportWithoutPhoto} /> : null}
    </>
  )
}
