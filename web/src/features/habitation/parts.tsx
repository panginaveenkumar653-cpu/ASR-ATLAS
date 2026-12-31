import { Distance } from '../../components/Value'
import type { DistanceInfo } from './model'

export function DistanceText({ straightMetres, roadMetres }: DistanceInfo) {
  return (
    <>
      <Distance metres={straightMetres} />
      {typeof roadMetres === 'number' && <> (by road <Distance metres={roadMetres} />)</>}
    </>
  )
}
export const FarWarning = ({ isVeryFar }: DistanceInfo) =>
  isVeryFar ? <p className="text-sm font-medium"><span aria-hidden="true">⚠ </span>Check data. A closer one may be missing from the records.</p> : null

export const DistanceNote = () => <p className="mb-2 break-after-avoid text-sm text-muted">Straight-line distance. The road journey can be longer.</p>
