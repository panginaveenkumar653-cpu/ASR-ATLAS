// The one place where a failure becomes words the user can act on.
export class ApiError extends Error {
  constructor(kind, status = null) {
    super(kind)
    this.kind = kind
    this.status = status
  }
}

export function kindFromStatus(status) {
  if (status === 400 || status === 422) return 'invalid'
  if (status === 401) return 'signed-out'
  if (status === 403) return 'refused'
  if (status === 404) return 'missing'
  if (status === 429) return 'too-many'
  if (status === 409) return 'conflict'
  if ([502, 503, 504].includes(status)) return 'unreachable'
  return 'server'
}

const MESSAGES = {
  'signed-out': ['Sign-in needed', 'You must be signed in to see this information.'],
  refused: ['Access refused', 'Your role or area does not allow this. Ask the district office if you need access.'],
  missing: ['Data not available', 'The server does not provide this information yet. No figures are shown in its place.'],
  invalid: ['Details not accepted', 'The server did not accept these details. Check them and try again.'],
  'too-many': ['Too many attempts', 'Wait a few minutes, then try again.'],
  conflict: ['Record already changed', 'Someone has changed this record. Reload the list and check it again.'],
  unreachable: ['Cannot reach the server', 'Check your connection, then try again.'],
  'bad-response': ['Unexpected reply from the server', 'The reply was not in the agreed format, so it is not shown.'],
  server: ['The server had a problem', 'Nothing was changed on this screen. Try again in a moment.'],
}

export function describeError(error) {
  const [title, message] = MESSAGES[error?.kind] ?? ['Something went wrong', 'Reload the page and try again.']
  return { title, message }
}
