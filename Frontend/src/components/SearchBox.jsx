import { useEffect, useState } from 'react'
import { isSearchResult } from '../api/checks.js'
import { apiGet } from '../api/client.js'
import { describeError } from '../api/errors.js'

const WAIT_MS = 250
const MIN_LETTERS = 2

// Type-ahead search. `renderItem` draws a suggestion and `onChoose` receives the chosen one.
export default function SearchBox({ id, label, path, noneText, renderItem, onChoose }) {
  const [text, setText] = useState('')
  const [result, setResult] = useState(null) // { term, items } or { term, error }
  const [active, setActive] = useState(-1)
  const [open, setOpen] = useState(false)
  const term = text.trim()

  // Ask the server once typing pauses. A newer search cancels the older one.
  useEffect(() => {
    if (term.length < MIN_LETTERS) return undefined
    const controller = new AbortController()
    const timer = setTimeout(() => {
      apiGet(`${path}?q=${encodeURIComponent(term)}`, { signal: controller.signal, check: isSearchResult }).then(
        (data) => { if (!controller.signal.aborted) { setResult({ term, items: data.items }); setActive(-1) } },
        (error) => { if (!controller.signal.aborted) setResult({ term, error }) },
      )
    }, WAIT_MS)
    return () => { clearTimeout(timer); controller.abort() }
  }, [term, path])

  const current = result?.term === term ? result : null
  const items = current?.items ?? []
  const showList = open && items.length > 0
  const choose = (item) => { setOpen(false); onChoose(item) }

  function handleKey(event) {
    if (event.key === 'Escape') setOpen(false)
    if (!showList) return
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((active + 1) % items.length) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1) }
    if (event.key === 'Enter' && active >= 0) { event.preventDefault(); choose(items[active]) }
  }

  let message = ''
  if (term.length >= MIN_LETTERS) {
    if (!current) message = 'Searching…'
    else if (current.error) message = `${describeError(current.error).title}. ${describeError(current.error).message}`
    else if (items.length === 0) message = noneText
  }

  return (
    <div className="search" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false) }}>
      <label htmlFor={id}>{label}</label>
      <input
        id={id} type="search" role="combobox" autoComplete="off" placeholder="Type at least 2 letters"
        aria-expanded={showList} aria-controls={`${id}-options`} aria-autocomplete="list"
        aria-activedescendant={showList && active >= 0 ? `${id}-option-${active}` : undefined}
        value={text} onFocus={() => setOpen(true)} onKeyDown={handleKey}
        onChange={(event) => { setText(event.target.value); setOpen(true) }}
      />
      {showList && (
        <ul id={`${id}-options`} role="listbox" aria-label={label}>
          {items.map((item, index) => (
            <li
              key={item.stableId} id={`${id}-option-${index}`} role="option" aria-selected={index === active}
              onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}
            >
              {renderItem(item)}
            </li>
          ))}
        </ul>
      )}
      <p className="search-message" role="status">{message}</p>
    </div>
  )
}
