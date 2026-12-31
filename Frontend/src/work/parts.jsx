// Small pieces shared by the sections of the work file.
import { ErrorState, Loading } from '../components/States.jsx'
import Value from '../components/Value.jsx'

export function Section({ id, title, children }) {
  return (
    <section id={id} className="work-section" aria-labelledby={`${id}-title`}>
      <h2 id={`${id}-title`}>{title}</h2>
      {children}
    </section>
  )
}

// Each section loads by itself, so one failure does not hide the others.
export function Loaded({ request, isEmpty, children }) {
  if (request.status === 'loading') return <Loading />
  if (request.status === 'error') return <ErrorState error={request.error} onRetry={request.reload} />
  return isEmpty?.(request.data) ? <NotRecorded /> : children(request.data)
}

// An empty list means nobody entered anything. It does not mean "none" or zero.
export const NotRecorded = () => <p><Value /></p>

export function CallLink({ phone }) {
  if (!phone) return <span>Phone: <Value /></span>
  const number = String(phone).replace(/[\s()-]/g, '')
  // Only a complete number becomes a link. We never add or guess digits.
  if (!/^\+?\d{6,15}$/.test(number)) return <span>Phone: {String(phone)}</span>
  return <a className="button" href={`tel:${number}`}>Call {String(phone)}</a>
}

export function Person({ person }) {
  return <><Value>{person?.name}</Value>{person?.name && <> <CallLink phone={person.phone} /></>}</>
}

// Opens a file only if the server sent a normal web address.
export function FileLink({ file, children }) {
  if (!file?.url || !/^(https?:\/\/|\/(?!\/))/.test(file.url)) return <Value />
  return <a href={file.url} target="_blank" rel="noopener noreferrer">{children}</a>
}
