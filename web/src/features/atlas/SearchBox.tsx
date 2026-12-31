import { useId, useState, type KeyboardEvent } from 'react'
import { describeError } from '../../api/errors'
import Value from '../../components/Value'
import { titleText, type SearchItem } from './model'
import { useSearch } from './queries'

const KINDS: Record<SearchItem['kind'], string> = { village: 'Village', work: 'Work', road: 'Road', building: 'Building' }

export default function SearchBox({ onChoose, onlyKind, label = 'Search villages, works, roads and buildings' }: { onChoose: (item: SearchItem) => void; onlyKind?: SearchItem['kind']; label?: string }) {
  const id = useId()
  const [text, setText] = useState('')
  const [active, setActive] = useState(-1)
  const [isOpen, setIsOpen] = useState(false)
  const { data, error, isLongEnough } = useSearch(text)
  const items = ((isLongEnough && data?.items) || []).filter(({ kind }) => !onlyKind || kind === onlyKind)
  const showList = isOpen && items.length > 0

  function choose(item: SearchItem) {
    setIsOpen(false)
    setText('')
    onChoose(item)
  }
  function onKeyDown(event: KeyboardEvent) {
    if (event.key === 'Escape') { event.preventDefault(); if (showList) setIsOpen(false); else setText('') }
    if (!showList) return
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((active + 1) % items.length) }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive(active <= 0 ? items.length - 1 : active - 1) }
    const item = items[Math.max(active, 0)] // Enter without arrows takes the first result
    if (event.key === 'Enter' && item) { event.preventDefault(); choose(item) }
  }

  let message = ''
  if (isLongEnough && isOpen) {
    if (error) message = `${describeError(error).title}. ${describeError(error).message}`
    else if (!data) message = 'Searching…'
    else message = items.length === 0 ? 'Nothing found. Try another spelling.' : ''
  }

  return (
    <div className="relative w-full max-w-xl lg:flex lg:max-w-4xl lg:items-center lg:gap-3" onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setIsOpen(false) }}>
      <label htmlFor={`${id}-input`} className="shrink-0 text-sm font-medium">{label}</label>
      <div className="relative grow">
        <input
          id={`${id}-input`} type="search" role="combobox" className="field" autoComplete="off" spellCheck={false} placeholder="Type at least 2 letters"
          aria-expanded={showList} aria-controls={`${id}-list`} aria-autocomplete="list" aria-activedescendant={showList && active >= 0 ? `${id}-${active}` : undefined}
          value={text} onFocus={() => setIsOpen(true)} onKeyDown={onKeyDown}
          onChange={(event) => { setText(event.target.value); setActive(-1); setIsOpen(true) }}
        />
        {showList && (
          <ul id={`${id}-list`} role="listbox" aria-label="Search results" className="absolute z-20 max-h-96 w-full overflow-y-auto rounded border border-field bg-white">
            {items.map((item, index) => (
              <li key={`${item.kind}:${item.id}`} id={`${id}-${index}`} role="option" aria-selected={index === active}
                ref={(element) => { if (index === active) element?.scrollIntoView?.({ block: 'nearest' }) }}
                className={`cursor-pointer border-b border-l-4 border-b-line px-3 py-2 ${index === active ? 'border-l-brand bg-ground' : 'border-l-white hover:bg-ground'}`}
                onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
                <span className="font-medium">{titleText({ ...item, layer: item.kind === 'road' ? 'roads' : 'structures' })}</span>
                {/* Many villages share a name, so the place is always shown. */}
                <small className="block text-muted">{KINDS[item.kind]} · <Value>{item.gp}</Value> GP, <Value>{item.mandal}</Value> mandal</small>
              </li>
            ))}
          </ul>
        )}
        <p role="status" className={message ? 'absolute z-10 w-full rounded border border-line bg-white px-3 py-2 text-sm' : 'sr-only'}>
          {message || (showList ? `${items.length} results` : '')}
        </p>
      </div>
    </div>
  )
}
