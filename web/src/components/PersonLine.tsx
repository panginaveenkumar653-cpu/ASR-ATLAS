import { z } from 'zod'
import CallButton from './CallButton'
import Value from './Value'

export const personSchema = z.object({ name: z.string().nullable(), phone: z.string().nullable() }).nullable()
export type Person = z.infer<typeof personSchema>

export default function PersonLine({ role, person }: { role: string; person: Person }) {
  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-x-3 print:block">
      <span className="min-w-0 break-words"><small className="block text-muted">{role}</small><Value>{person?.name}</Value></span>
      {person?.phone?.trim() && <span className="print:hidden"><CallButton phone={person.phone} name={person.name} /></span>}
      {person && <span className={`text-sm ${person.phone?.trim() ? 'hidden print:block' : ''}`}>Phone: <Value>{person.phone}</Value></span>}
    </div>
  )
}
