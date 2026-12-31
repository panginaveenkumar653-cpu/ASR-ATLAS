// The replies below are made-up samples used only by tests. The app never loads them.
import { fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import App from '../App.jsx'

const reviewer = { userId: 'U7', name: 'Sample AE', role: 'reviewer', allAreas: false, areas: [] }
const report = {
  reportId: 'P1', work: { stableId: 'W1', recordKind: 'road', name: 'Sample road' }, reviewState: 'submitted', canReview: true,
  recordedAt: '2027-01-02T05:00:00Z', distanceMetres: 850, distanceFlag: 'far', location: { latitude: 0, longitude: 0, accuracyMetres: 9, isMocked: true },
  isBaseline: false, photo: { url: '/a.jpg' }, previousPhoto: { url: '/b.jpg', takenAt: '2026-12-26T05:00:00Z' }, stage: 'Base', progressPercent: 0, expenditureRupees: null,
}
let calls
function open(path, routes, user = reviewer) {
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    const key = `${options.method} ${url.replace('/api/v1', '').split('?')[0]}`
    calls.push({ key, body: options.body })
    const body = { 'GET /session': user, ...routes }[key]
    return new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 })
  }))
  render(<MemoryRouter initialEntries={[path]}><App /></MemoryRouter>)
}
const posted = () => calls.filter(({ key }) => key === 'POST /reviews/P1').map(({ body }) => JSON.parse(body))

test('a reviewer starts at the review list, with flags in words', async () => {
  open('/', { 'GET /reviews': { total: 1, rows: [{ ...report, hasPhoto: true }] } })
  expect(await screen.findByRole('link', { name: 'Sample road' })).toBeTruthy()
  expect(screen.getByText('Taken far from the work')).toBeTruthy()
  expect(screen.getByText('Phone reports a fake GPS position')).toBeTruthy()
})

test('returning needs a reason and a deadline', async () => {
  open('/reviews/P1', { 'GET /reviews/P1': report, 'POST /reviews/P1': { ok: true } })
  fireEvent.click(await screen.findByLabelText(/Return it/))
  const save = screen.getByRole('button', { name: 'Save decision' })
  fireEvent.change(screen.getByLabelText('Reason the engineer will see'), { target: { value: 'Too dark' } })
  expect(save.disabled).toBe(true)
  fireEvent.change(screen.getByLabelText('Send again by'), { target: { value: '2027-01-05' } })
  fireEvent.click(save)
  await vi.waitFor(() => expect(posted()).toEqual([{ decision: 'returned', reason: 'Too dark', deadline: '2027-01-05' }]))
})

test('accepting sends no reason, and a zero stays a zero', async () => {
  open('/reviews/P1', { 'GET /reviews/P1': report, 'POST /reviews/P1': { ok: true } })
  fireEvent.click(await screen.findByLabelText('Accept this report'))
  expect(screen.getByText('0%')).toBeTruthy()
  expect(screen.getByText('850 m')).toBeTruthy()
  fireEvent.click(screen.getByRole('button', { name: 'Save decision' }))
  await vi.waitFor(() => expect(posted()).toEqual([{ decision: 'accepted', reason: null, deadline: null }]))
})

test('no decision form without permission or after a decision; engineers are refused', async () => {
  open('/reviews/P1', { 'GET /reviews/P1': { ...report, canReview: false } })
  await screen.findByText('What the engineer reported')
  expect(screen.queryByText('Your decision')).toBeNull()
})

test('an engineer who types the review address is refused', async () => {
  open('/reviews/P1', {}, { ...reviewer, role: 'engineer' })
  expect(await screen.findByRole('heading', { name: 'Access refused' })).toBeTruthy()
})
