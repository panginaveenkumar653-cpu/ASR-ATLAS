// Small format checks. A wrong reply shows an error instead of a wrong number.
const isWholeNumber = (value) => Number.isInteger(value) && value >= 0

// null is allowed: it means "the server has not counted this".
const isCount = (value) => value === null || isWholeNumber(value)

// Missing, or a real number. Text such as "1200.00" is refused, because showing
// it as "Not recorded" would hide money that exists.
const isNumberOrMissing = (value) => value === null || value === undefined || Number.isFinite(value)

export const isSummary = (data) =>
  Array.isArray(data?.items) &&
  data.items.every((item) => typeof item?.key === 'string' && isCount(item.count))

export const isPage = (data) => Array.isArray(data?.rows) && isWholeNumber(data.total)

const isTime = (value) => typeof value === 'string' && !Number.isNaN(Date.parse(value))

export const isQueues = (data) => isSummary(data) && isTime(data.asOf)

export const isQueuePage = (data) =>
  isPage(data) && isTime(data.asOf) &&
  data.rows.every((row) => typeof row?.work?.stableId === 'string' && isNumberOrMissing(row.pendingRupees))

const isKindCount = (item) =>
  isWholeNumber(item?.total) && isWholeNumber(item.mapped) && item.mapped <= item.total
const isBounds = (value) => value === null || (Array.isArray(value) && value.length === 4 && value.every(Number.isFinite))

export const isAtlasSummary = (data) =>
  ['habitation', 'road', 'structure'].every((kind) => isKindCount(data?.counts?.[kind])) && isBounds(data.bounds) &&
  isNumberOrMissing(data.costRupees)

export const isFeatures = (data) =>
  data?.type === 'FeatureCollection' && Array.isArray(data.features) &&
  data.features.every((feature) =>
    feature?.geometry && typeof feature.properties?.stableId === 'string' &&
    ['habitation', 'road', 'structure'].includes(feature.properties.recordKind))

export const isOptions = (data) =>
  Object.values(data?.filters ?? { missing: null }).every((list) =>
    Array.isArray(list) && list.every((option) => typeof option?.value === 'string'))

export const isSearchResult = (data) =>
  Array.isArray(data?.items) && data.items.every((item) => typeof item?.stableId === 'string')

export const isVillage = (data) =>
  typeof data?.stableId === 'string' && isNumberOrMissing(data.costRupees) &&
  ['roads', 'structures', 'works'].every((key) =>
    Array.isArray(data[key]) && data[key].every((work) => isNumberOrMissing(work.costRupees)))

export const isProposal = (data) =>
  typeof data?.proposalId === 'string' && ['pending', 'approved', 'rejected'].includes(data.status)

const ROLES = ['officer', 'engineer', 'reviewer', 'field_staff']

export const isSession = (data) =>
  typeof data?.userId === 'string' && ROLES.includes(data.role) &&
  typeof data.allAreas === 'boolean' && Array.isArray(data.areas)

export const isStaff = (data) =>
  typeof data?.userId === 'string' && Array.isArray(data.areaAssignments) && Array.isArray(data.workAssignments)

export const isWork = (data) =>
  typeof data?.stableId === 'string' && Array.isArray(data.officers) &&
  [data.progressPercent, data.sanction?.amountRupees, data.agreement?.amountRupees].every(isNumberOrMissing)

export const isReview = (data) =>
  typeof data?.reportId === 'string' && typeof data.work?.stableId === 'string' &&
  [data.progressPercent, data.expenditureRupees, data.distanceMetres].every(isNumberOrMissing)

const AI_RESULTS = ['visible_progress', 'no_visible_change', 'possible_damage', 'cannot_compare']
const isPhoto = (photo) => typeof photo?.photoId === 'string' && typeof photo.viewpointId === 'string'

export const isComparison = (data) =>
  typeof data?.comparisonId === 'string' && Array.isArray(data.checks) && isPhoto(data.laterPhoto) &&
  (data.earlierPhoto === null || isPhoto(data.earlierPhoto)) &&
  ['baseline', 'pending', 'retrying', 'failed', 'done'].includes(data.state) &&
  (data.state !== 'done' || AI_RESULTS.includes(data.ai?.result))

export const isItemList = (data) => Array.isArray(data?.items)

export const isBilling = (data) =>
  Array.isArray(data?.bills) && Array.isArray(data.claims) && typeof data.totals === 'object' && data.totals !== null &&
  Object.values(data.totals).every(isNumberOrMissing) &&
  data.claims.every((claim) => isNumberOrMissing(claim.amountRupees)) &&
  data.bills.every((bill) =>
    [bill.grossRupees, bill.netPassedRupees, bill.paidRupees, bill.pendingRupees].every(isNumberOrMissing) &&
    Array.isArray(bill.payments) && bill.payments.every((payment) => isNumberOrMissing(payment.amountRupees)))
