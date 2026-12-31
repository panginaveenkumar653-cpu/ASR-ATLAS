// Always a symbol plus words, so the meaning never depends on colour.
const SYMBOLS = { ok: '✓', warning: '!', neutral: '–' }

export default function StatusBadge({ tone = 'neutral', children }) {
  return (
    <span className={`badge badge-${tone}`}>
      <span aria-hidden="true">{SYMBOLS[tone]}</span> {children}
    </span>
  )
}
