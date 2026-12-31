// Every call to the server. `fetch` is passed in, so tests can use a real local server.
export class ApiError extends Error {
  constructor(kind, status = null) {
    super(kind)
    this.kind = kind
    this.status = status
  }
}

const MESSAGES = {
  unreachable: 'No connection to the server.',
  'signed-out': 'Sign in again to continue.',
  refused: 'The server refused this. Your role or area may have changed.',
  rejected: 'The server did not accept this report.',
  'too-many': 'Too many tries. Wait a few minutes.',
  missing: 'The server does not provide this yet.',
  server: 'The server had a problem.',
  'bad-response': 'The server sent an unexpected reply.',
}
export const describeError = (error) => MESSAGES[error?.kind] ?? 'Something went wrong.'

function kindFromStatus(status) {
  if (status === 401) return 'signed-out'
  if (status === 403) return 'refused'
  if (status === 404) return 'missing'
  if ([400, 409, 413, 415, 422].includes(status)) return 'rejected'
  if (status === 429) return 'too-many'
  if ([502, 503, 504].includes(status)) return 'unreachable'
  return 'server'
}

const isText = (value) => typeof value === 'string' && value !== ''
const isUser = (data) => isText(data?.token) && isText(data.user?.userId)
const isReceipt = (id) => (data) => data?.reportId === id && (data.photoSha256 === null || isText(data.photoSha256))
const isWorks = (data) =>
  Array.isArray(data?.works) &&
  data.works.every((work) => isText(work?.stableId) && Array.isArray(work.viewpoints) &&
    work.viewpoints.every((viewpoint) => isText(viewpoint?.viewpointId)))

export function createApi({ baseUrl, fetch, token }) {
  async function send(url, { method = 'GET', json, bytes, headers, withToken = true, timeoutMs = 30000 } = {}) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      const response = await fetch(url, {
        method,
        credentials: 'omit', // the app uses its token, never cookies
        headers: {
          Accept: 'application/json',
          ...(withToken && token && { Authorization: `Bearer ${token}` }),
          ...(json && { 'Content-Type': 'application/json' }),
          ...headers,
        },
        body: json ? JSON.stringify(json) : bytes,
        signal: controller.signal,
      })
      if (!response.ok) throw new ApiError(kindFromStatus(response.status), response.status)
      return new Uint8Array(await response.arrayBuffer())
    } catch (error) {
      throw error instanceof ApiError ? error : new ApiError('unreachable')
    } finally {
      clearTimeout(timer)
    }
  }

  async function call(path, options, check) {
    const body = await send(baseUrl + path, options)
    let data
    try {
      data = JSON.parse(new TextDecoder().decode(body))
    } catch {
      throw new ApiError('bad-response')
    }
    if (!check(data)) throw new ApiError('bad-response')
    return data
  }

  return {
    signIn: (username, password) => call('/mobile/session', { method: 'POST', json: { username, password } }, isUser),
    signOut: () => send(`${baseUrl}/mobile/session`, { method: 'DELETE' }),
    getWorks: () => call('/mobile/works', {}, isWorks),
    // PUT with the phone's own ID: sending it twice gives the same single report.
    putReport: (id, report) => call(`/mobile/reports/${id}`, { method: 'PUT', json: report }, isReceipt(id)),
    putPhoto: (id, bytes, sha256) => call(`/mobile/reports/${id}/photo`, {
      method: 'PUT', bytes, headers: { 'Content-Type': 'image/jpeg', 'X-Photo-SHA256': sha256 }, timeoutMs: 180000,
    }, isReceipt(id)),
    // A signed link points at file storage, so our token must not go with it.
    getSignedFile: (url) => {
      if (!/^https?:\/\//.test(url ?? '')) throw new ApiError('bad-response')
      return send(url, { withToken: false, timeoutMs: 60000 })
    },
  }
}
