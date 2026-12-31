// The replies are invented and used only by tests.
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { bill, listOf, makeMoney, makeWork, officers, payment, reports, viewpoints } from '../../../e2e/fakeWork'
import { sumMoney } from '../../lib/money'
import { routes } from '../../routes/routes'
import AuthProvider from '../auth/AuthProvider'
import { pendingOf, statusOf, totalPending } from './model'

let work: ReturnType<typeof makeWork>
let money: { bills: ReturnType<typeof bill>[]; uncertifiedClaims: ReturnType<typeof makeMoney>['uncertifiedClaims'] }
let replies: Record<string, () => unknown>
let sent: { path: string; body: unknown }[]
let workLoads: number
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false }
  work = makeWork(); money = makeMoney(); sent = []; workLoads = 0
  replies = {
    '/me': () => ({ id: 'u1', name: 'Sample', role: 'DEE', jurisdiction: null }), '/config': () => ({ releaseVersion: 'r1', cutOffDate: null }),
    '/works/W1': () => { workLoads += 1; return work }, '/works/W1/money': () => money, '/works/W1/officers': () => listOf(officers),
    '/damage-records?state=not_closed&workId=W1': () => listOf([]),
    '/works/W1/reports': () => listOf(reports), '/works/W1/viewpoints': () => listOf(viewpoints), '/photos/p1/url': () => ({ url: '/p1.jpg' }),
  }
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit = {}) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    if (init.method === 'POST') sent.push({ path, body: JSON.parse(String(init.body)) })
    const reply = replies[(init.method === 'POST' ? 'POST ' : '') + path]?.()
    return reply instanceof Response ? reply : new Response(JSON.stringify(reply ?? {}), { status: reply ? 200 : 404 })
  }))
})
const open = () => render(<AuthProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/works/W1'] })} /></AuthProvider>)
const region = (name: string) => screen.findByRole('region', { name })
const textOf = async (name: string) => (await region(name)).textContent

test('a part-paid bill, with paise', () => {
  expect(pendingOf(bill('1', '500000.00', [payment('a', '200000.25'), payment('b', '100000')]))).toEqual({ missing: null, netPassed: '500000.00', paid: '300000.25', pending: '199999.75' })
})
test('a fully paid bill, and a bill with no payment made', () => {
  expect(pendingOf(bill('2', '300000.10', [payment('c', '300000.10')]))).toMatchObject({ pending: '0.00' })
  expect(pendingOf(bill('3', '0.30', []))).toMatchObject({ paid: '0.00', pending: '0.30' })
})
test('a missing amount is named, never taken as 0', () => {
  expect(pendingOf(bill('1', null, []))).toEqual({ missing: ['net amount passed'] })
  expect(pendingOf(bill('1', '5', null))).toEqual({ missing: ['payments made'] })
  expect(pendingOf(bill('1', '5', [payment('z', null)]))).toEqual({ missing: ['amount of payment PAY-z'] })
  expect(totalPending([bill('1', '5', []), bill('2', null, null)])).toEqual({ missing: ['net amount passed of Bill 2', 'payments made of Bill 2'] })
})
test('sums are exact where floats are not', () => {
  expect(sumMoney(['0.1', '0.2'])).toBe('0.30')
  expect(sumMoney(['9007199254740993.01'], ['0.02'])).toBe('9007199254740992.99')
  expect(sumMoney(['-0.05'], [])).toBe('-0.05')
  expect(sumMoney(['1'], ['2.5'])).toBe('-1.50')
})
test('a finished work is not handed over without a transfer document', () => {
  const accepted = { stage: null, progressPercent: 100, updatedAt: null, quantities: [] }
  const document = { documentReference: 'T-1', handoverDate: '2026-12-30', recordedBy: null, recordedAt: null }
  for (const status of ['In progress', 'Completed, handover pending', 'Handed over', null] as const) expect(statusOf({ status, accepted, handover: null }).status).toBe('Completed, handover pending')
  expect(statusOf({ status: 'Handed over', accepted, handover: { ...document, documentReference: ' ' } }).status).toBe('Completed, handover pending')
  expect(statusOf({ status: 'Handed over', accepted, handover: document })).toEqual({ status: 'Handed over', differs: false })
  expect(statusOf({ status: 'In progress', accepted: { ...accepted, progressPercent: 99 }, handover: null }).status).toBe('In progress')
})

test('the four answers come from the API fields', async () => {
  open()
  expect(await textOf('What was promised?')).toContain('₹18,75,000.50Target: 31 Oct 2026, extended to 31 Jan 2027')
  expect(await textOf('What is delivered?')).toContain('55% acceptedStage: Base course')
  expect(await textOf('What is holding it up?')).toContain('SAMPLE bottleneck B1Open for: 41 daysDue: 20 Dec 2026 Overdue')
  expect(within(await region('Who is responsible?')).getByRole('link').getAttribute('href')).toBe('tel:+910000000000')
})

test('money: the calculation per bill, with uncertified claims apart', async () => {
  open()
  const bills = within(await screen.findByRole('list', { name: 'Certified bills' })).getAllByRole('listitem')
  expect(bills[0]?.textContent).toContain('Net amount passed₹5,00,000− Payment PAY-a, 5 Oct 2026₹2,00,000.25− Payment PAY-b, 5 Oct 2026₹1,00,000= Pending certified payment₹1,99,999.75')
  expect(bills[0]?.textContent).toContain('Waiting at: SAMPLE accounts desk')
  expect(bills[1]?.textContent).toContain('= Pending certified payment₹0Fully paid')
  expect(screen.getByTestId('total-pending').textContent).toBe('₹1,99,999.75')
  expect(await textOf('Claims not certified yet')).toContain('Claimed: ₹77,777')
})

test('money: a missing amount shows Cannot calculate and its name', async () => {
  money.bills = [bill('7', null, [])]
  open()
  const [row] = within(await screen.findByRole('list', { name: 'Certified bills' })).getAllByRole('listitem')
  expect(row?.textContent).toContain('Net amount passedNot recorded')
  expect(row?.textContent).toContain('Cannot calculate. Missing: net amount passed')
  expect(screen.getByTestId('total-pending').textContent).toBe('Cannot calculate. Missing: net amount passed of Bill 7')
})

test('a report that waits for review does not change the main progress', async () => {
  open()
  const waiting = await region('Reported, awaiting review')
  expect(waiting.textContent).toContain('Reported progress: 80%')
  expect(waiting.textContent).toContain('Cannot compareEngineer’s decision: Not decided yet')
  expect(within(screen.getByRole('list', { name: 'Reviewed reports' })).getByText(/Accepted by/).textContent).toContain('SAMPLE AE')
  expect(screen.getByTestId('accepted-progress').textContent).toBe('55% accepted')
})

test('a shared road lists every village, and its cost once', async () => {
  open()
  const part = await region('Identity and location')
  expect(within(part).getByRole('list', { name: 'Linked villages' }).children).toHaveLength(3)
  expect(part.textContent).toContain('one work with one cost')
  expect(part.textContent).not.toContain('₹')
})

test('the original date stays beside an extension, and past officers stay visible', async () => {
  open()
  const rows = within(await screen.findByRole('list', { name: 'Dates' })).getAllByRole('listitem').map((row) => row.textContent)
  expect(rows[1]).toContain('Original target date 31 Oct 2026')
  expect(rows[2]).toContain('Approved extension 1 31 Jan 2027')
  const engineers = within(await screen.findByRole('list', { name: 'EA officers' })).getAllByRole('listitem').map((row) => row.textContent)
  expect(engineers[0]).toContain('SAMPLE EA now Now')
  expect(engineers[1]).toContain('SAMPLE EA before EarlierFrom 1 Apr 2026 to 30 Jun 2026')
  expect((await region('Officers')).textContent).toContain('EENot recorded')
})

test('field notes keep the original text and mark unchecked values', async () => {
  open()
  const rows = within(await screen.findByRole('list', { name: 'Values taken from the notes' })).getAllByRole('listitem').map((row) => row.textContent)
  expect(rows[0]).toContain('Length: 4.2 km ⚠ Extracted from notes, needs checking')
  expect(rows[1]).toContain('Verified by SAMPLE AE')
  expect(screen.getByText(/SAMPLE note line 1/).textContent).toBe('SAMPLE note line 1\nlength 4.2 km')
})

test('missing data reads well, and no action shows without permission', async () => {
  work = { ...work, name: null, department: null, status: null, sourceStatus: null, villages: [], geometry: null, scope: null, accepted: null, actionOwner: null, contractor: null, grant: null, sanction: null, agreement: null,
    dates: { start: null, originalTarget: null, completed: null, extensions: [] }, issues: [], fieldNotes: null, actions: { canAddIssue: false, canRecordHandover: false, issueOwners: [] } }
  money = { bills: [], uncertifiedClaims: [] }
  open()
  expect((await region('Grant, sanction, agreement and contractor')).textContent).toBe('Grant, sanction, agreement and contractorGrantNot recordedSanctionNot recordedAgreementNot recordedContractorNot recorded')
  expect(await screen.findByText('No certified bill is recorded.')).toBeTruthy()
  expect(await textOf('What is holding it up?')).toContain('No open bottleneck is recorded')
  expect(document.body.textContent).not.toMatch(/₹0|undefined|null|NaN|Not recorded%/)
  expect(screen.queryByRole('button', { name: /bottleneck|handover/i })).toBeNull()
})

test('one failed section does not blank the page', async () => {
  replies['/works/W1/money'] = () => new Response('{}', { status: 403 })
  open()
  expect(await within(await region('Money')).findByRole('alert')).toBeTruthy()
  expect(await textOf('Dates')).toContain('31 Oct 2026')
})

test('handover: document and date are required, it is confirmed, and the work is loaded again', async () => {
  work.accepted = { stage: 'Done', progressPercent: 100, updatedAt: null, quantities: [] }
  replies['POST /works/W1/handover'] = () => { work = { ...work, status: 'Handed over', handover: { documentReference: 'T-1', handoverDate: '2026-12-30', recordedBy: 'Sample', recordedAt: '2026-12-31T00:00:00Z' } }; return {} }
  open()
  const part = await region('Handover')
  expect(part.textContent).toContain('not handed over until the transfer document is recorded')
  expect(screen.getByText(/The record says “In progress”/)).toBeTruthy()
  await userEvent.click(within(part).getByRole('button', { name: 'Record handover' }))
  const save = () => within(part).getAllByRole('button', { name: 'Record handover', hidden: true })
  await userEvent.type(within(part).getByLabelText('Transfer document reference'), 'T-1')
  expect(save()[0]?.matches(':disabled')).toBe(true)
  await userEvent.type(within(part).getByLabelText('Handover date'), '2026-12-30')
  await userEvent.click(save()[0] as HTMLElement)
  expect(sent).toEqual([])
  const before = workLoads
  await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Record handover' }))
  await waitFor(() => expect(part.textContent).toContain('Transfer document: T-1'))
  expect(sent).toEqual([{ path: '/works/W1/handover', body: { documentReference: 'T-1', handoverDate: '2026-12-30' } }])
  expect(workLoads).toBeGreaterThan(before)
  expect(part.textContent).toContain('Still to be paid on certified bills: ₹1,99,999.75')
  expect(within(part).queryByRole('button', { name: 'Record handover' })).toBeNull()
})

test('closing a bottleneck needs proof, and a refusal keeps the text', async () => {
  replies['POST /issues/B1/close'] = () => new Response('{}', { status: 403 })
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Close this bottleneck' }))
  const save = screen.getByRole('button', { name: 'Close bottleneck' })
  expect(save.matches(':disabled')).toBe(true)
  await userEvent.type(screen.getByLabelText(/^Closure proof/), 'Letter 5')
  await userEvent.click(save)
  expect((await screen.findByText(/^Not saved\./)).textContent).toContain('You do not have access')
  expect(screen.getByLabelText(/^Closure proof/)).toHaveProperty('value', 'Letter 5')
})
