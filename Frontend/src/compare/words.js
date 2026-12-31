// All wording for photo checks, AI results and decisions, in one place.
export const AI_RESULTS = {
  visible_progress: 'Visible progress',
  no_visible_change: 'No visible change',
  possible_damage: 'Possible damage: inspection needed',
  cannot_compare: 'Cannot compare',
}

export const DECISIONS = {
  progress_seen: 'I can see progress',
  no_change_seen: 'I see no change',
  inspection_requested: 'Inspect the site',
  no_damage_seen: 'I see no damage',
  cannot_compare: 'These photos cannot be compared',
}

const CHECKS = {
  identical_photo: ['Identical photo: rejected', 'This exact photo was sent before. A new live photo is needed.'],
  wrong_viewpoint: ['Wrong viewpoint', 'The photo does not seem to be from the chosen viewpoint. Stand at the marked place and take it again.'],
  blurry: ['Blurry photo', 'Hold the phone still and take it again.'],
  too_dark: ['Photo too dark', 'Take it again in better light.'],
  gps_flag: ['GPS needs checking', 'The GPS position does not fit this work. The reviewer decides.'],
  compass_flag: ['Direction needs checking', 'The phone was pointing a different way from the viewpoint. The reviewer decides.'],
}

export function checkMessage({ code, sameVisit }) {
  if (code === 'near_duplicate') {
    if (sameVisit === true) return ['Almost the same photo', 'Taken on the same visit. Take one from another side.']
    // Work that has not moved looks the same a week later. That is evidence, not cheating.
    return ['Very similar to an earlier photo', 'Taken in a different week, so it is not rejected. Sent to the reviewer.']
  }
  return CHECKS[code] ?? ['Photo check', `The server reported "${code}". The reviewer decides.`]
}

const FAILURES = {
  timeout: 'The AI service took too long to answer.',
  service_unavailable: 'The AI service was not available.',
  limit_reached: 'The limit for AI checks has been reached for now.',
  photo_unreadable: 'The AI service could not open one of the photos.',
  invalid_reply: 'The AI answer was not in the agreed form, so it was not used.',
}
export const failureMessage = (code) => FAILURES[code] ?? 'The AI check did not finish.'

// Whole days between two dates on the calendar in India.
export function gapInDays(earlier, later) {
  const day = (time) => Math.floor((new Date(time).getTime() + 5.5 * 3600000) / 86400000)
  const gap = day(later) - day(earlier)
  return earlier && later && Number.isFinite(gap) ? gap : null
}
