// The replies below are made-up samples used only by tests. The app never loads them.
import { fireEvent, render, screen, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { isBilling, isWork } from '../api/checks.js'
import App from '../App.jsx'
import { handoverStatus, pendingIsWrong, repairStatus } from '../work/rules.js'

const noTotals = { netPassedRupees: null, paidRupees: null, pendingRupees: null }
const emptyPage = { total: 0, rows: [] }
const empty = {
  'GET /session': { userId: 'U1', name: 'Sample officer', role: 'officer', allAreas: true, areas: [] },
  'GET /works/S1': { stableId: 'S1', recordKind: 'structure', name: null, officers: [] },
  'GET /works/S1/bills': { totals: noTotals, bills: [], claims: [] },
  'GET /works/S1/bottlenecks': { items: [] }, 'GET /works/S1/damage': { items: [] },
  'GET /works/S1/photos': emptyPage, 'GET /works/S1/reports': emptyPage,
  'GET /works/S1/ai-results': emptyPage, 'GET /works/S1/history': emptyPage,
}
const calls = []
async function open(routes = {}) {
  calls.length = 0
  vi.stubGlobal('fetch', vi.fn(async (url, { method }) => {
    const key = `${method} ${url.replace('/api/v1', '').split('?')[0]}`
    calls.push(key)
    const body = { ...empty, ...routes }[key]
    return body ? new Response(JSON.stringify(body)) : new Response('{}', { status: 404 })
  }))
  render(<MemoryRouter initialEntries={['/works/S1']}><App /></MemoryRouter>)
  await screen.findByRole('region', { name: 'History' })
  await vi.waitFor(() => expect(screen.queryAllByText('Loading…')).toHaveLength(0))
}
const section = (name) => within(screen.getByRole('region', { name }))

test('ACCEPTANCE: a work with no data says Not recorded in every section, with no zero or invented value', async () => {
  await open()
  const names = ['Identity and contract', 'Officers responsible now', 'Target dates', 'Bills and payments', 'Bottlenecks', 'Photos', 'Weekly reports', 'AI results and human decisions', 'Handover', 'Damage records', 'History']
  for (const name of names) {
    expect(section(name).getAllByText('Not recorded').length, name).toBeGreaterThan(0)
    expect(screen.getByRole('region', { name }).textContent, name).not.toMatch(/₹|\b0\b|undefined|null|NaN|Invalid/)
  }
  for (const label of ['Contractor', 'Agreement number', 'Agreement amount', 'Sanctioned amount', 'Paid', 'Pending certified payment', 'Net amount passed']) {
    expect(screen.getByText(label).nextSibling.textContent, label).toBe('Not recorded')
  }
})

test('the server’s pending amount is shown, claims stay separate, and a real zero is shown', async () => {
  await open({
    'GET /works/S1/bills': {
      totals: { netPassedRupees: 100000, paidRupees: 40000, pendingRupees: 60000 },
      bills: [{ billId: 'B1', billNumber: 'SAMPLE/1', netPassedRupees: 100000, paidRupees: 0, pendingRupees: 100000, deskName: 'Accounts', payments: [] }],
      claims: [{ claimId: 'C1', amountRupees: 77000 }, { claimId: 'C2', amountRupees: 1234.5 }],
    },
  })
  const money = section('Bills and payments')
  expect(money.getByText('₹60,000')).toBeTruthy()
  expect(money.getByText('₹0')).toBeTruthy()
  expect(money.getByText('₹1,234.50')).toBeTruthy()
  expect(money.getByText('Accounts')).toBeTruthy()
  expect(money.getByText('₹77,000').closest('.claim')).toBeTruthy()
  expect(money.queryByText(/do not add up/)).toBeNull()
})

test('money sent as text is refused, not hidden as Not recorded', () => {
  expect(isBilling({ totals: { ...noTotals, pendingRupees: '1200.00' }, bills: [], claims: [] })).toBe(false)
  expect(isWork({ stableId: 'S1', officers: [], agreement: { amountRupees: '5' } })).toBe(false)
  expect(isBilling({ totals: noTotals, bills: [], claims: [] })).toBe(true)
})

test('pending check allows paise and missing values', () => {
  expect(pendingIsWrong({ netPassedRupees: 0.3, paidRupees: 0.1, pendingRupees: 0.2 })).toBe(false)
  expect(pendingIsWrong({ netPassedRupees: 10, paidRupees: 1, pendingRupees: 10 })).toBe(true)
  expect(pendingIsWrong({ netPassedRupees: 10, paidRupees: null, pendingRupees: 10 })).toBe(false)
})

test('handover needs a dated document, whatever the progress', () => {
  expect(handoverStatus({ progressPercent: 100, handover: null })).toBe('pending')
  expect(handoverStatus({ progressPercent: 100, handover: { transferredOn: '2027-01-01' } })).toBe('pending')
  expect(handoverStatus({ progressPercent: 100, handover: { transferredOn: '2027-01-01', documentNumber: 'D1' } })).toBe('transferred')
  expect(handoverStatus({ progressPercent: 60 })).toBe('not-due')
  expect(handoverStatus({ progressPercent: null })).toBe('not-recorded')
})

test('unpaid bills stay visible after handover', async () => {
  await open({
    'GET /works/S1': { ...empty['GET /works/S1'], progressPercent: 100, handover: { transferredOn: '2027-01-01', documentNumber: 'D1' } },
    'GET /works/S1/bills': { totals: { netPassedRupees: 500, paidRupees: 100, pendingRupees: 400 }, bills: [], claims: [] },
  })
  const handover = section('Handover')
  expect(handover.getByText('Handed over')).toBeTruthy()
  expect(handover.getByText(/₹400 of certified payment is still pending/)).toBeTruthy()
})

test('original date and extension are separate; phones call only when complete', async () => {
  await open({
    'GET /works/S1': {
      ...empty['GET /works/S1'], originalTargetDate: '2026-10-01',
      extensions: [{ extensionId: 'E1', extendedTo: '2027-02-01', orderNumber: 'O1' }],
      officers: [{ userId: 'U5', name: 'Person A', phone: '+91 00000 00000' }, { userId: 'U6', name: 'Person B', phone: 'ext 12' }],
    },
  })
  expect(screen.getByText('Original target date').nextSibling.textContent).toBe('1 Oct 2026')
  expect(screen.getByText('Extended to').nextSibling.textContent).toBe('1 Feb 2027')
  expect(screen.getByRole('link', { name: /Call/ }).getAttribute('href')).toBe('tel:+910000000000')
  expect(screen.getByText('Phone: ext 12')).toBeTruthy()
})

test('closing without proof and repair without verification are not shown as finished', async () => {
  expect(repairStatus({ repairedOn: '2027-01-01' })).toBe('unverified')
  await open({
    'GET /works/S1/bottlenecks': { items: [{ bottleneckId: 'X', description: 'Sample', closedOn: '2027-01-01', closureProof: null }] },
    'GET /works/S1/damage': { items: [{ damageId: 'D', description: 'Sample', passability: 'not_passable', repair: { repairedOn: '2027-01-01' } }] },
  })
  expect(screen.getByText('Closed without proof')).toBeTruthy()
  expect(screen.getByText('Repair reported, not verified')).toBeTruthy()
  expect(screen.getByText('Not passable')).toBeTruthy()
})

test('an ended photo link offers a new one', async () => {
  await open({ 'GET /works/S1/photos': { total: 1, rows: [{ photoId: 'P1', viewpointName: 'Front', thumbnailUrl: '/x.jpg', url: '/y.jpg' }] } })
  fireEvent.error(screen.getByAltText('Photo, Front'))
  const before = calls.filter((key) => key.endsWith('/photos')).length
  fireEvent.click(screen.getByRole('button', { name: 'Get a new link' }))
  await vi.waitFor(() => expect(calls.filter((key) => key.endsWith('/photos')).length).toBe(before + 1))
})

test('an AI result stands beside the human decision; one missing section does not hide the rest', async () => {
  await open({
    'GET /works/S1/ai-results': { total: 1, rows: [{ comparisonId: 'C', state: 'done', result: 'possible_damage', reason: 'Sample reason', humanDecision: null }] },
    'GET /works/S1/reports': undefined,
  })
  expect(screen.getByText('Possible damage: inspection needed')).toBeTruthy()
  expect(section('Weekly reports').getByText('Data not available')).toBeTruthy()
  expect(section('Bills and payments').getAllByText('Not recorded').length).toBeGreaterThan(0)
})
