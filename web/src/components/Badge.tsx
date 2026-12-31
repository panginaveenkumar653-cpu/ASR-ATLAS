import { ACCESS_STATES, EXISTING_LABEL, type AccessState, type WorkStatus } from '../lib/words'
import Icon, { type IconName } from './Icon'
import Value from './Value'

// Icon + words. The colour only repeats what the words already say.
function Badge({ icon, colour, children }: { icon: IconName; colour: string; children: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded border border-line bg-white px-1.5 py-0.5 text-sm font-medium">
      <Icon name={icon} className={colour} />
      {children}
    </span>
  )
}

const STATUS: Record<WorkStatus | typeof EXISTING_LABEL, { icon: IconName; colour: string }> = {
  'Not started': { icon: 'circle', colour: 'text-not-started' },
  'In progress': { icon: 'progress', colour: 'text-in-progress' },
  Halted: { icon: 'stop', colour: 'text-halted' },
  'Completed, handover pending': { icon: 'check', colour: 'text-brand' },
  'Handed over': { icon: 'doubleCheck', colour: 'text-brand' },
  [EXISTING_LABEL]: { icon: 'building', colour: 'text-existing' },
}

interface StatusBadgeProps {
  status: WorkStatus | typeof EXISTING_LABEL | null
  /** The words in the source data, such as "Halted / stopped". Shown beside the app status. */
  sourceText?: string | null
}

export function StatusBadge({ status, sourceText }: StatusBadgeProps) {
  return (
    <span className="inline-flex flex-wrap items-center gap-x-2 gap-y-1">
      {status ? <Badge {...STATUS[status]}>{status}</Badge> : <Value>{null}</Value>}
      {sourceText?.trim() && <small className="text-muted">Source: {sourceText}</small>}
    </span>
  )
}

const ACCESS: Record<AccessState, { icon: IconName; colour: string }> = {
  Connected: { icon: 'check', colour: 'text-brand' },
  'Suspected unconnected': { icon: 'warning', colour: 'text-suspected' },
  'Confirmed unconnected': { icon: 'cross', colour: 'text-halted' },
  Unknown: { icon: 'question', colour: 'text-not-started' },
}

export function AccessBadge({ access }: { access: AccessState | null }) {
  return access && ACCESS_STATES.includes(access) ? <Badge {...ACCESS[access]}>{access}</Badge> : <Value>{null}</Value>
}
