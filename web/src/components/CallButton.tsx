import Icon from './Icon'

/** A link that opens the dialler. Shows nothing when there is no number, and never adds or guesses digits. */
export default function CallButton({ phone, name }: { phone: string | null | undefined; name?: string | null }) {
  if (!phone?.trim()) return null
  const number = phone.replace(/[\s()-]/g, '')
  if (!/^\+?\d{6,15}$/.test(number)) return <span>{phone}</span> // not a complete number, so not a link
  return (
    <a className="btn whitespace-nowrap" href={`tel:${number}`}>
      <Icon name="phone" />
      Call {name?.trim() && <><span className="sr-only">{name}</span> </>}{phone}
    </a>
  )
}
