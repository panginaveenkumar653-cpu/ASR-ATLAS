// Which role sees which section. This only tidies the screen for the user.
// The SERVER must check role and area on every call: hiding a link is not security.
const EVERYONE = ['officer', 'engineer', 'reviewer', 'field_staff']

const SECTIONS = {
  dashboard: { label: 'Dashboard', roles: ['officer', 'reviewer'] },
  'my-works': { label: 'My works', roles: ['engineer'] },
  reviews: { label: 'Reports to review', roles: ['reviewer'] },
  atlas: { label: 'Atlas', roles: EVERYONE },
  proposals: { label: 'Proposals', roles: ['officer', 'field_staff'] },
  staff: { label: 'Staff and assignments', roles: ['officer'] },
  reconciliation: { label: 'Reconciliation', roles: ['officer'] },
  'data-quality': { label: 'Data quality', roles: ['officer'] },
}

const LABELS = {
  officer: 'District officer',
  engineer: 'Field engineer',
  reviewer: 'AE/AEE reviewer',
  field_staff: 'Field staff',
}

export const roleLabel = (role) => LABELS[role] ?? role
export const mayOpen = (role, section) => SECTIONS[section].roles.includes(role)
export const menuFor = (role) =>
  Object.entries(SECTIONS).filter(([key]) => mayOpen(role, key)).map(([key, { label }]) => ({ to: `/${key}`, label }))
const START_PAGES = { officer: '/dashboard', engineer: '/my-works', reviewer: '/reviews' }
export const startPage = (role) => START_PAGES[role] ?? '/atlas'

export const areaText = ({ mandal, gp }) => (gp ? `${gp}, ${mandal}` : `${mandal} (whole mandal)`)
export function areasText({ allAreas, areas }) {
  if (allAreas) return 'Whole district'
  return areas?.length ? areas.map(areaText).join('; ') : 'No area assigned'
}
