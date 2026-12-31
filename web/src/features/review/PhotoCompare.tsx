import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react'
import { usePhotoLink, type PhotoLink } from '../../components/usePhotoLink'
import { DateText } from '../../components/Value'
import { gapText, type ReviewPhoto } from './model'

interface View { zoom: number; x: number; y: number } // x and y: parts of the frame, from its middle
const START: View = { zoom: 1, x: 0, y: 0 }
const limit = (value: number, most: number) => Math.min(most, Math.max(-most, value))
const zoomTo = (view: View, wanted: number): View => {
  const zoom = Math.min(8, Math.max(1, wanted))
  const edge = (zoom - 1) / 2 // the photo always covers the middle of the frame
  return { zoom, x: limit((view.x * zoom) / view.zoom, edge), y: limit((view.y * zoom) / view.zoom, edge) }
}
const moveBy = ({ zoom, x, y }: View, right: number, down: number): View => zoomTo({ zoom, x: x + right, y: y + down }, zoom)

interface PhotoCompareProps { viewpoint: string; now: ReviewPhoto | null; before: ReviewPhoto | null }

/** Both photos share one zoom and one position, so they always show the same part. */
export default function PhotoCompare({ viewpoint, now, before }: PhotoCompareProps) {
  if (now && before) return <Pair viewpoint={viewpoint} now={now} before={before} />
  const only = now ?? before
  return (
    <div className="grid grid-cols-2 gap-2">
      <figure><Caption title="Last accepted" photo={before} />{before ? <Single photo={before} alt={`Last accepted, ${viewpoint}`} /> : <Missing>No accepted photo of this viewpoint yet</Missing>}</figure>
      <figure><Caption title="This week" photo={now} />{now ? <Single photo={now} alt={`This week, ${viewpoint}`} /> : <Missing>No photo of this viewpoint this week</Missing>}</figure>
      {!only && <p className="col-span-2">There is nothing to compare for this viewpoint.</p>}
    </div>
  )
}

const FRAME = 'relative aspect-square w-full overflow-hidden rounded border border-line bg-ground sm:aspect-[4/3]'
const Missing = ({ children }: { children: string }) => <p className={`${FRAME} grid place-content-center p-2 text-center text-sm`}>{children}</p>
const Caption = ({ title, photo }: { title: string; photo: ReviewPhoto | null }) => (
  <figcaption className="mb-1 text-sm"><strong>{title}</strong>{photo && <><br /><DateText value={photo.takenAt} /></>}</figcaption>
)

function Single({ photo, alt }: { photo: ReviewPhoto; alt: string }) {
  const link = usePhotoLink(photo.id)
  const [view, setView] = useState(START)
  return <><Stage view={view} onView={setView}><div className={FRAME}><Picture link={link} alt={alt} view={view} /></div></Stage><ZoomButtons view={view} onView={setView} /></>
}

function Pair({ viewpoint, now, before }: { viewpoint: string; now: ReviewPhoto; before: ReviewPhoto }) {
  const links = { now: usePhotoLink(now.id), before: usePhotoLink(before.id) }
  const [mode, setMode] = useState<'side' | 'slider'>('side')
  const [part, setPart] = useState(50)
  const [view, setView] = useState(START)
  const [altNow, altBefore] = [`This week, ${viewpoint}`, `Last accepted, ${viewpoint}`]
  return (
    <div>
      <div className="mb-2 flex flex-wrap items-center gap-2">
        <div role="group" aria-label="How to compare" className="flex gap-2">
          {([['side', 'Side by side'], ['slider', 'Slider']] as const).map(([value, label]) => (
            <button key={value} type="button" className={mode === value ? 'btn-primary' : 'btn'} aria-pressed={mode === value} onClick={() => setMode(value)}>{label}</button>
          ))}
        </div>
        <ZoomButtons view={view} onView={setView} />
      </div>
      <p className="mb-2 font-medium">{gapText(before, now)}</p>
      <div className={mode === 'side' ? 'grid grid-cols-2 gap-2' : 'flex justify-between'}><Caption title="Last accepted" photo={before} /><Caption title="This week" photo={now} /></div>
      <Stage view={view} onView={setView}>
        {mode === 'side' ? (
          <div className="grid grid-cols-2 gap-2">
            <div className={FRAME}><Picture link={links.before} alt={altBefore} view={view} /></div>
            <div className={FRAME}><Picture link={links.now} alt={altNow} view={view} /></div>
          </div>
        ) : (
          <div className={`${FRAME} mx-auto max-w-3xl`}>
            <Picture link={links.now} alt={altNow} view={view} />
            <div className="absolute inset-0 bg-ground" style={{ clipPath: `inset(0 ${100 - part}% 0 0)` }}><Picture link={links.before} alt={altBefore} view={view} /></div>
            <span aria-hidden="true" className="absolute inset-y-0 w-1 -translate-x-1/2 border-x border-ink bg-white" style={{ left: `${part}%` }} />
          </div>
        )}
      </Stage>
      {mode === 'slider' && (
        <label className="mx-auto mt-1 block max-w-3xl text-sm">Move between the last accepted photo and this week’s
          <input type="range" min={0} max={100} value={part} aria-valuetext={`${part}% last accepted photo, ${100 - part}% this week`} className="block min-h-11 w-full" onChange={({ target }) => setPart(Number(target.value))} />
        </label>
      )}
    </div>
  )
}

function Picture({ link: { url, hasFailed, onLoad, onError, retry }, alt, view }: { link: PhotoLink; alt: string; view: View }) {
  if (url) {
    return (
      <img src={url} alt={alt} draggable={false} className="pointer-events-none absolute inset-0 size-full object-contain select-none" onLoad={onLoad} onError={onError}
        style={{ transform: `translate(${view.x * 100}%, ${view.y * 100}%) scale(${view.zoom})` }} />
    )
  }
  return hasFailed
    ? <div className="absolute inset-0 grid place-content-center gap-1 p-2 text-center text-sm">Photo not available<button type="button" className="btn" onPointerDown={(event) => event.stopPropagation()} onClick={retry}>Retry</button></div>
    : <div role="status" className="absolute inset-0 grid place-content-center text-sm">Loading photo</div>
}

const ZoomButtons = ({ view, onView }: { view: View; onView: (view: View) => void }) => (
  <div role="group" aria-label="Zoom of the photos" className="flex items-center gap-2">
    <button type="button" className="btn min-w-11" aria-label="Make the photos smaller" disabled={view.zoom === 1} onClick={() => onView(zoomTo(view, view.zoom / 1.5))}>−</button>
    <output className="min-w-10 text-center text-sm tabular-nums">{view.zoom.toFixed(1)}×</output>
    <button type="button" className="btn min-w-11" aria-label="Make the photos larger" disabled={view.zoom === 8} onClick={() => onView(zoomTo(view, view.zoom * 1.5))}>+</button>
    {view.zoom > 1 && <button type="button" className="btn" onClick={() => onView(START)}>Reset</button>}
  </div>
)

const STEPS: Record<string, readonly [number, number]> = { ArrowLeft: [0.1, 0], ArrowRight: [-0.1, 0], ArrowUp: [0, 0.1], ArrowDown: [0, -0.1] }

/** Drag to move, two fingers to zoom, or the keyboard. */
function Stage({ view, onView, children }: { view: View; onView: (change: (view: View) => View) => void; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null)
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  useEffect(() => {
    // Ctrl + wheel, and a pinch on a touchpad. A plain wheel still scrolls the page.
    const element = box.current
    const onWheel = (event: WheelEvent) => {
      if (!event.ctrlKey) return
      event.preventDefault()
      onView((now) => zoomTo(now, now.zoom * Math.exp(-event.deltaY / 200)))
    }
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => element?.removeEventListener('wheel', onWheel)
  }, [onView])

  const spread = () => { const [a, b] = [...fingers.current.values()]; return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0 }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const last = fingers.current.get(event.pointerId)
    if (!last) return
    const spreadBefore = spread()
    fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY })
    const ratio = spreadBefore > 0 ? spread() / spreadBefore : 1
    const frame = box.current?.querySelector('.overflow-hidden')?.getBoundingClientRect()
    if (!frame?.width) return
    const share = fingers.current.size
    onView((now) => zoomTo(moveBy(now, (event.clientX - last.x) / frame.width / share, (event.clientY - last.y) / frame.height / share), now.zoom * ratio))
  }
  const lift = (event: PointerEvent) => { fingers.current.delete(event.pointerId) }
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.target !== event.currentTarget) return
    const step = STEPS[event.key]
    if (step && view.zoom > 1) onView((now) => moveBy(now, step[0], step[1]))
    else if (event.key === '+' || event.key === '=') onView((now) => zoomTo(now, now.zoom * 1.5))
    else if (event.key === '-') onView((now) => zoomTo(now, now.zoom / 1.5))
    else return
    event.preventDefault()
  }
  return (
    <div
      ref={box} role="group" tabIndex={0} aria-label="Photos. Plus and minus zoom, arrow keys move." onKeyDown={onKeyDown}
      style={{ touchAction: view.zoom > 1 ? 'none' : 'pan-y' }} className={view.zoom > 1 ? 'cursor-grab active:cursor-grabbing' : ''}
      onPointerDown={(event) => { fingers.current.set(event.pointerId, { x: event.clientX, y: event.clientY }); event.currentTarget.setPointerCapture(event.pointerId) }}
      onPointerMove={onPointerMove} onPointerUp={lift} onPointerCancel={lift}
    >
      {children}
    </div>
  )
}
