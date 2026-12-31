import StatusBadge from './StatusBadge.jsx'

// Flags ask the reviewer to look closer. They never reject a report by themselves.
export default function EvidenceFlags({ report }) {
  const flags = [
    report.isTest === true && 'TEST ENTRY',
    report.replacesReportId && 'Replaces a returned report',
    report.distanceFlag === 'far' && 'Taken far from the work',
    report.distanceFlag === 'not_checked' && 'Distance not checked',
    report.location === null && 'No GPS',
    report.location?.isMocked === true && 'Phone reports a fake GPS position',
    report.hasPhoto === false && 'No photo',
  ].filter(Boolean)
  if (flags.length === 0) return 'No flags'
  return <span className="flags">{flags.map((flag) => <StatusBadge key={flag} tone="warning">{flag}</StatusBadge>)}</span>
}
