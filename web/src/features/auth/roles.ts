import type { Role } from '../../api/session'

// Which role sees which screen. This only tidies the menu: the SERVER must check every request.
const ALL: readonly Role[] = ['EA', 'AE_AEE', 'DEE', 'EE', 'DISTRICT_OFFICER', 'ADMIN']
const NOT_EA = ALL.filter((role) => role !== 'EA')

export const SCREENS = {
  atlas: { path: '/', label: 'Atlas', roles: ALL, inMenu: true },
  habitation: { path: '/habitations/:id', label: 'Habitation', roles: ALL, inMenu: false },
  work: { path: '/works/:id', label: 'Work', roles: ALL, inMenu: false },
  dashboard: { path: '/dashboard', label: 'Dashboard', roles: NOT_EA, inMenu: true },
  review: { path: '/reviews/:id', label: 'Review', roles: NOT_EA, inMenu: false },
  priority: { path: '/access-priority', label: 'Access priority', roles: NOT_EA, inMenu: true },
  proposals: { path: '/proposals', label: 'Proposals', roles: ALL, inMenu: true },
  damage: { path: '/damage', label: 'Damage', roles: ALL, inMenu: true },
  dataQuality: { path: '/data-quality', label: 'Data quality', roles: ['DISTRICT_OFFICER', 'ADMIN'], inMenu: true },
} as const satisfies Record<string, { path: string; label: string; roles: readonly Role[]; inMenu: boolean }>
export type Screen = keyof typeof SCREENS

const ROLE_LABELS: Record<Role, string> = {
  EA: 'Field engineer', AE_AEE: 'AE/AEE reviewer', DEE: 'DEE', EE: 'EE', DISTRICT_OFFICER: 'District officer', ADMIN: 'Administrator',
}
/** Field staff add proposals and damage. Assumed: every engineer, EA to EE. */
export const isFieldStaff = (role: Role) => ['EA', 'AE_AEE', 'DEE', 'EE'].includes(role)
export const roleLabel = (role: Role) => ROLE_LABELS[role]

export function mayOpen(role: Role, screen: Screen): boolean {
  const roles: readonly Role[] = SCREENS[screen].roles
  return roles.includes(role)
}
export const menuFor = (role: Role) => Object.values(SCREENS).filter((screen) => {
  const roles: readonly Role[] = screen.roles
  return screen.inMenu && roles.includes(role)
})
