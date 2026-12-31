import { Link } from 'react-router'
import { areaText } from '../config/roles.js'
import Value, { RecordName } from './Value.jsx'

// The area or work that an assignment or a history row is about.
export default function AssignmentTarget({ item }) {
  if (item.kind === 'area' && item.area) return <>Area: {areaText(item.area)}</>
  if (item.kind === 'work' && item.work) {
    return (
      <Link to={`/works/${encodeURIComponent(item.work.stableId)}`}>
        <RecordName row={item.work} /> <small>ID: {item.work.stableId}</small>
      </Link>
    )
  }
  return <Value />
}
