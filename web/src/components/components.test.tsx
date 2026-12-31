import { render, screen } from '@testing-library/react'
import { expect, test, vi } from 'vitest'
import { AccessBadge, StatusBadge } from './Badge'
import CallButton from './CallButton'
import DataTable from './DataTable'
import FilterBar from './FilterBar'
import Value, { DateText, Distance, Money } from './Value'
import { ACCESS_STATES, EXISTING_LABEL, WORK_STATUSES } from '../lib/words'

const textOf = (element: React.ReactElement) => render(element).container.textContent

test.each([
  [null, 'Not recorded'], [undefined, 'Not recorded'], ['', 'Not recorded'], ['  ', 'Not recorded'], [Number.NaN, 'Not recorded'],
  [0, '0'], ['0', '0'], [false, 'No'], [true, 'Yes'], [125000, '1,25,000'], ['పాడేరు', 'పాడేరు'],
])('Value %j shows %s', (value, text) => expect(textOf(<Value>{value}</Value>)).toBe(text))

test.each([
  [null, 'Not recorded'], ['0.00', '₹0'], ['0', '₹0'], ['-0.00', '₹0'], ['999.00', '₹999'], ['1000', '₹1,000'],
  ['1250000.00', '₹12,50,000'], ['100000.5', '₹1,00,000.50'], ['0.05', '₹0.05'], ['-2500.00', '-₹2,500'],
  ['90071992547409931234.56', '₹9,00,71,99,25,47,40,99,31,234.56'], // a float would lose these digits
  ['12,000', 'Amount not readable'], ['', 'Amount not readable'],
])('Money %j shows %s', (amount, text) => expect(textOf(<Money amount={amount} />)).toBe(text))

test.each([
  [null, false, 'Not recorded'],
  ['2026-12-31', false, '31 Dec 2026'],
  ['2026-12-31', true, '31 Dec 2026'], // no time was given, so none is shown
  ['2026-12-31T18:29:59Z', false, '31 Dec 2026'],
  ['2026-12-31T18:30:00Z', false, '1 Jan 2027'], // midnight in India
  ['2026-09-05T06:35:00Z', true, '5 Sep 2026, 12:05 pm'],
  ['2026-12-31T10:00:00', false, 'Date not readable'], // no time zone
  ['2026-02-31', false, 'Date not readable'],
  ['31/12/2026', false, 'Date not readable'],
] as const)('DateText %j shows the day in India', (value, withTime, text) => expect(textOf(<DateText value={value} withTime={withTime} />)).toBe(text))

test.each([
  [null, 'Not recorded'], [0, '0 m'], [849.6, '850 m'], [999.4, '999 m'], [999.7, '1 km'], [1000, '1 km'], [1250, '1.3 km'], [12000, '12 km'], [-5, 'Distance not readable'],
])('Distance %j shows %s', (metres, text) => expect(textOf(<Distance metres={metres} />)).toBe(text))

test('every status and access state shows its exact words with an icon', () => {
  for (const status of [...WORK_STATUSES, EXISTING_LABEL] as const) {
    const { container } = render(<StatusBadge status={status} />)
    expect(container.textContent).toBe(status)
    expect(container.querySelector('svg')).toBeTruthy()
  }
  for (const access of ACCESS_STATES) expect(textOf(<AccessBadge access={access} />)).toBe(access)
  expect(textOf(<StatusBadge status={null} sourceText="Not grounded" />)).toBe('Not recordedSource: Not grounded')
  expect(textOf(<AccessBadge access={null} />)).toBe('Not recorded')
})

test('CallButton is a link only for a complete number', () => {
  const { container, rerender } = render(<CallButton phone={null} />)
  expect(container.innerHTML).toBe('')
  rerender(<CallButton phone="+91 90000 00000" name="Sample" />)
  expect(screen.getByRole('link', { name: 'Call Sample +91 90000 00000' }).getAttribute('href')).toBe('tel:+919000000000')
  rerender(<CallButton phone="ask office" />)
  expect(screen.queryByRole('link')).toBeNull()
  expect(container.textContent).toBe('ask office')
})

test('DataTable shows the total from the API, and an empty list says so', () => {
  const columns = [{ key: 'name', header: 'Name', render: (row: { id: string; name: string | null }) => <Value>{row.name}</Value> }]
  const more = vi.fn()
  const { rerender } = render(<DataTable caption="Sample" columns={columns} rows={[{ id: '1', name: null }]} rowKey={(row) => row.id} total={3905} onLoadMore={more} />)
  expect(screen.getByText('Showing 1 of 3,905')).toBeTruthy()
  expect(screen.getByRole('cell').textContent).toBe('Not recorded')
  screen.getByRole('button', { name: 'Show more' }).click()
  expect(more).toHaveBeenCalledOnce()
  rerender(<DataTable caption="Sample" columns={columns} rows={[]} rowKey={(row) => row.id} total={0} />)
  expect(screen.getByText('No records')).toBeTruthy()
})

test('FilterBar tells apart missing choices, empty choices and an unknown value', () => {
  render(<FilterBar onChange={() => {}} onClear={() => {}} values={{ a: 'x' }} filters={[
    { name: 'a', label: 'A', options: [{ value: 'y', label: null }] }, { name: 'b', label: 'B', options: [] }, { name: 'c', label: 'C', options: null },
  ]} />)
  const chosen = (label: string) => screen.getByLabelText<HTMLSelectElement>(label).selectedOptions[0]?.textContent
  expect([chosen('A'), chosen('B'), chosen('C')]).toEqual(['x (not in the list)', 'Not recorded', 'Not available'])
  expect(screen.getByRole('button', { name: 'Clear filters (1)' })).toBeTruthy()
})
