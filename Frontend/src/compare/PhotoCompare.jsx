import { useState } from 'react'
import { DateValue } from '../components/Value.jsx'
import { Photo } from '../work/EvidenceSections.jsx'
import { gapInDays } from './words.js'

function Gap({ earlier, later }) {
  const days = gapInDays(earlier.takenAt, later.takenAt)
  if (days === null) return <p>Time between photos: <span className="missing">Not recorded</span></p>
  if (days < 0) return <p className="notice notice-warning" role="alert">The dates are in the wrong order. Check the phone’s clock before using this comparison.</p>
  return <p>Time between photos: <strong>{days === 0 ? 'same day' : `${days} ${days === 1 ? 'day' : 'days'}`}</strong></p>
}

export default function PhotoCompare({ earlier, later, onReload }) {
  const [view, setView] = useState('side')
  const [position, setPosition] = useState(50)

  // Two different places must never be shown as "before and after".
  if (earlier.viewpointId !== later.viewpointId) {
    return <p className="notice notice-warning" role="alert">These photos are from different viewpoints, so they are not shown as a comparison.</p>
  }

  const first = <Photo url={earlier.url} alt="Earlier photo" onReload={onReload} />
  const second = <Photo url={later.url} alt="Later photo" onReload={onReload} />
  return (
    <>
      <Gap earlier={earlier} later={later} />
      <div className="actions" role="group" aria-label="How to compare">
        <button type="button" aria-pressed={view === 'side'} onClick={() => setView('side')}>Side by side</button>
        <button type="button" aria-pressed={view === 'slider'} onClick={() => setView('slider')}>Slider</button>
      </div>
      {view === 'side' ? (
        <div className="photo-pair">
          <figure><figcaption>Earlier: <DateValue value={earlier.takenAt} /></figcaption>{first}</figure>
          <figure><figcaption>Later: <DateValue value={later.takenAt} /></figcaption>{second}</figure>
        </div>
      ) : (
        <div className="slider">
          <p className="slider-dates"><span>Left, earlier: <DateValue value={earlier.takenAt} /></span><span>Right, later: <DateValue value={later.takenAt} /></span></p>
          <div className="slider-photos">
            {second}
            <div className="slider-top" style={{ clipPath: `inset(0 ${100 - position}% 0 0)` }}>{first}</div>
            <div className="slider-line" style={{ left: `${position}%` }} />
          </div>
          <label className="field">
            Move to compare
            <input type="range" min="0" max="100" value={position} onChange={(event) => setPosition(Number(event.target.value))} />
          </label>
        </div>
      )}
    </>
  )
}
