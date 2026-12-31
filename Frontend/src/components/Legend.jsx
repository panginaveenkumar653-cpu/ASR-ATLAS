import { ACCESS, ROAD_COLOR, STRUCTURE_COLOR } from '../config/access.js'

export default function Legend() {
  return (
    <ul className="legend" aria-label="Map legend">
      {Object.entries(ACCESS).map(([key, { label, symbol, color }]) => (
        <li key={key}><span className="key key-circle" style={{ background: color }} aria-hidden="true">{symbol}</span>Village: {label.toLowerCase()}</li>
      ))}
      <li><span className="key key-line" style={{ background: ROAD_COLOR }} aria-hidden="true" />Road</li>
      <li><span className="key key-square" style={{ background: STRUCTURE_COLOR }} aria-hidden="true" />Structure</li>
      <li><span className="key key-circle key-cluster" aria-hidden="true">12</span>Group of villages (square: structures)</li>
    </ul>
  )
}
