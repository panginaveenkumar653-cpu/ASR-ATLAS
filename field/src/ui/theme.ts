// Dark text on white, for sunlight. Every text colour has a contrast of at least 7:1 on its background (src/core.test.ts).
export const colors = {
  ink: '#14201a', muted: '#3d4b44', line: '#b9c5be', white: '#ffffff', ground: '#eef2ef', brand: '#14573f',
  halted: '#9c1c1c', haltedGround: '#fdecec', warn: '#5c3a00', warnGround: '#fff1d0',
} as const
/** The smallest height and width of anything that is pressed: more than the 48 dp that is asked for. */
export const TOUCH = 56
