// The exact words agreed for the product.
export const WORK_STATUSES = ['Not started', 'In progress', 'Halted', 'Completed, handover pending', 'Handed over'] as const
export type WorkStatus = (typeof WORK_STATUSES)[number]

// An existing building with no active work is not a work, so this is not a work status.
export const EXISTING_LABEL = 'Existing, no active work'

export const ACCESS_STATES = ['Connected', 'Suspected unconnected', 'Confirmed unconnected', 'Unknown'] as const
export type AccessState = (typeof ACCESS_STATES)[number]
