// The few rules the page applies to facts from the server. Kept here so they are easy to test.

// 100% complete is not the same as handed over. That needs a dated transfer document.
export function handoverStatus({ progressPercent, handover }) {
  if (handover?.transferredOn && handover.documentNumber) return 'transferred'
  if (progressPercent === 100 || handover?.transferredOn) return 'pending'
  return Number.isFinite(progressPercent) ? 'not-due' : 'not-recorded'
}

export function repairStatus(repair) {
  if (repair?.verifiedBy && repair.verifiedAt) return 'verified'
  return repair?.repairedOn ? 'unverified' : 'not-recorded'
}

// The page shows the server's pending figure. This only checks that it adds up.
export function pendingIsWrong({ netPassedRupees, paidRupees, pendingRupees }) {
  if (![netPassedRupees, paidRupees, pendingRupees].every(Number.isFinite)) return false
  return Math.round((netPassedRupees - paidRupees) * 100) !== Math.round(pendingRupees * 100)
}
