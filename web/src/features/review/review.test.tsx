// The replies are invented and used only by tests.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { makePhoto, makeReview, match } from '../../../e2e/fakeReview'
import { routes } from '../../routes/routes'
import AuthProvider from '../auth/AuthProvider'
import { daysBetween, moneyChange, numberChange, pairOf, pairQuantities, reviewSchema, textChange, whyNotDecide } from './model'

let review: ReturnType<typeof makeReview>
let me: { id: string; role: string }
let sent: unknown[]
let onDecision: () => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
beforeEach(() => {
  HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true }
  HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false }
  review = makeReview(); me = { id: 'u-ae', role: 'AE_AEE' }; sent = []; onDecision = () => json({})
  vi.stubGlobal('fetch', vi.fn(async (address: string, init: RequestInit = {}) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    if (init.method === 'POST') { sent.push(JSON.parse(String(init.body))); return onDecision() }
    if (path === '/me') return json({ ...me, name: 'Sample', jurisdiction: null })
    if (path === '/config') return json({ releaseVersion: 'r1', cutOffDate: null })
    if (path === '/reviews/r2') return json(review)
    if (path.startsWith('/photos/')) return json({ url: `/signed${path}` })
    return json({}, 404)
  }))
})
const open = () => render(<AuthProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/reviews/r2'] })} /></AuthProvider>)
const region = (name: string) => screen.findByRole('region', { name })
const setChecks = (checks: unknown) => { review.viewpoints = [{ id: 'front', name: 'Front', current: makePhoto('n', 'front', { checks, distanceMetres: 850 }), lastAccepted: null }] }
const parse = (change: (data: ReturnType<typeof makeReview>) => void) => { const data = makeReview(); change(data); return reviewSchema.parse(data) }
const firstOf = (change: (data: ReturnType<typeof makeReview>) => void) => { const [first] = parse(change).viewpoints; if (!first) throw new Error('No viewpoint'); return first }

test('a front photo is never paired with a back photo, or with one that was not accepted', () => {
  expect(pairOf(firstOf(() => {}))).toMatchObject({ now: { id: 'front-now' }, before: { id: 'front-old' }, refused: null })
  const swapped = pairOf(firstOf(({ viewpoints: [front] }) => { if (front) front.lastAccepted = makePhoto('back-old', 'back', { reportState: 'Accepted' }) }))
  expect(swapped.before).toBeNull()
  expect(swapped.refused).toContain('not an accepted photo of this viewpoint')
  expect(pairOf(firstOf(({ viewpoints: [front] }) => { if (front) front.lastAccepted = makePhoto('x', 'front', { reportState: 'Returned' }) })).before).toBeNull()
  expect(pairOf(firstOf(({ viewpoints: [front] }) => { if (front) front.current = makePhoto('x', 'back') })).now).toBeNull()
})

test('the gap counts calendar days in India, not blocks of 24 hours', () => {
  expect(daysBetween('2026-12-17T06:00:00Z', '2026-12-28T06:00:00Z')).toBe(11)
  expect(daysBetween('2026-12-17T18:00:00Z', '2026-12-17T19:00:00Z')).toBe(1) // 11:30 pm and 12:30 am in India
  expect(daysBetween('2026-12-28T06:00:00Z', '2026-12-17T06:00:00Z')).toBe(-11)
  expect(daysBetween(null, '2026-12-17T06:00:00Z')).toBeNull()
})

test('changes are exact, and a missing value is never taken as 0', () => {
  expect(numberChange(2.4, 2.1, 'm')).toEqual({ text: '0.3 m more', isLower: false })
  expect(numberChange(50, 55, 'points')).toEqual({ text: '5 points less', isLower: true })
  expect(numberChange(null, 55, '').text).toContain('Cannot be compared')
  expect(moneyChange('1250000.50', '1000000.25')).toEqual({ text: '₹2,50,000.25 more', isLower: false })
  expect(moneyChange(null, '1').text).toContain('Cannot be compared')
  expect(textChange('Walls ', 'Walls').text).toBe('No change')
  const { report, lastAccepted } = parse(() => {})
  expect(pairQuantities(report.quantities, lastAccepted?.quantities ?? []).map(({ item, change }) => `${item}: ${change.text}`)).toEqual(['Concrete: 0.3 m³ more', 'Doors: New in this report', 'Bricks: Left out of this report'])
})

test('who may decide', () => {
  const base = parse(() => {})
  expect(whyNotDecide(base, 'u-ae')).toBeNull()
  expect(whyNotDecide(base, 'u-ea')).toContain('You submitted this report')
  expect(whyNotDecide({ ...base, canDecide: false }, 'u-ae')).toContain('does not allow')
  expect(whyNotDecide({ ...base, state: 'Pending sync' }, 'u-ae')).toContain('still being sent')
})

test('both dates, the gap, the photo details and the report changes are shown', async () => {
  open()
  const photos = (await region('Photos')).textContent
  expect(photos).toContain('Gap between the photos: 11 days')
  for (const words of ['17 Dec 2026', '28 Dec 2026', 'SAMPLE EA', '6:00 pm', '0.10030, 0.10020', 'within 12 m', 'Distance from the building', '40 m']) expect(photos).toContain(words)
  expect(await screen.findByAltText('This week, Front')).toBeTruthy()
  expect(screen.getByAltText('Last accepted, Front')).toBeTruthy()
  const values = (await region('Report')).textContent
  for (const words of ['Roof slab', 'Walls', '5 points more', '₹12,50,000.50', '₹2,50,000.25 more', 'SAMPLE roof steel tied', 'SAMPLE cement late', 'SAMPLE cast slab', 'No change']) expect(values).toContain(words)
})

test('another viewpoint opens by itself, and a missing photo is said', async () => {
  open()
  await userEvent.click(await screen.findByRole('button', { name: /^Back/ }))
  expect((await region('Photos')).textContent).toContain('No photo of this viewpoint this week')
  expect(screen.queryByAltText(/Front/)).toBeNull()
  expect(screen.queryByRole('button', { name: 'Slider' })).toBeNull()
})

test('each check is a plain warning, and a similar photo of another week is not called a failure', async () => {
  setChecks([
    { kind: 'exact_duplicate', match: match({ workId: 'W9', workName: 'Other work' }) }, { kind: 'very_similar', match: match() }, { kind: 'very_similar', match: match({ isSameWeek: true }) },
    { kind: 'wrong_side', match: null }, { kind: 'blurred', match: null }, { kind: 'dark', match: null }, { kind: 'far_from_site', match: null },
  ])
  open()
  const items = within(await screen.findByRole('list', { name: 'Photo checks' })).getAllByRole('listitem').map((item) => item.textContent)
  expect(items[0]).toContain('Exact duplicate. This is the same file as a photo of another work, Other work, dated 17 Dec 2026')
  expect(items[1]).toContain('Similar to another week. Close to a photo of this work dated 17 Dec 2026. This is expected')
  expect(items[2]).toContain('Very similar.')
  expect(items.slice(3).map((item) => item?.split('.')[0])).toEqual(['For review: Maybe the wrong side', 'For review: Blurred', 'For review: Dark', 'For review: Far from the site'])
  expect(items[6]).toContain('850 m')
  expect(items.join(' ')).not.toMatch(/fail|reject/i)
})
test('checks that were not run are not shown as passed', async () => {
  setChecks(null)
  open()
  expect((await region('Photos')).textContent).toContain('Automatic photo checks: Not recorded')
})

test('a picture that fails gets one new link by itself, then Retry', async () => {
  open()
  const asked = () => vi.mocked(fetch).mock.calls.filter(([address]) => String(address).includes('/photos/front-now/')).length
  fireEvent.error(await screen.findByAltText('This week, Front'))
  expect(await screen.findByText('Photo not available')).toBeTruthy() // this server sent the same link again
  expect(asked()).toBe(2)
  await userEvent.click(screen.getByRole('button', { name: 'Retry' }))
  expect(await screen.findByAltText('This week, Front')).toBeTruthy()
})

test('Accept asks first, names what to look at, and cannot be pressed twice', async () => {
  let finish = () => {}
  onDecision = () => new Promise((resolve) => { finish = () => { review.state = 'Accepted'; review.decision = { result: 'Accepted', decidedBy: 'Sample', decidedAt: '2026-12-31T06:00:00Z', reason: null, deadline: null }; resolve(json({})) } })
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Accept report' }))
  const dialog = screen.getByRole('dialog')
  expect(dialog.textContent).toContain('No photo this week: Back.')
  expect(dialog.textContent).toContain('Photos marked for review: Front.')
  expect(sent).toEqual([])
  await userEvent.click(within(dialog).getByRole('button', { name: 'Accept report' }))
  const saving = await within(dialog).findByRole('button', { name: 'Saving…' })
  expect(saving.hasAttribute('disabled')).toBe(true)
  await userEvent.click(saving)
  finish()
  await waitFor(() => expect(screen.getByRole('region', { name: 'Decision' }).textContent).toContain('Accepted by Sample'))
  expect(sent).toEqual([{ decision: 'accept' }])
})

test('Return needs a reason and a deadline', async () => {
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Return report' }))
  const save = () => screen.getByRole('button', { name: 'Return report' })
  expect(save().hasAttribute('disabled')).toBe(true)
  await userEvent.type(screen.getByLabelText(/^Reason/), '   ')
  fireEvent.change(screen.getByLabelText('Deadline'), { target: { value: '2099-01-10' } })
  expect(save().hasAttribute('disabled')).toBe(true)
  await userEvent.type(screen.getByLabelText(/^Reason/), 'Back photo missing')
  await userEvent.click(save())
  expect(screen.getByRole('dialog').textContent).toContain('10 Jan 2099')
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Return report' }))
  await waitFor(() => expect(sent).toEqual([{ decision: 'return', reason: 'Back photo missing', deadline: '2099-01-10' }]))
})

test('a lost connection keeps the typed text and does not say the decision was refused', async () => {
  onDecision = () => json({}, 503)
  open()
  await userEvent.click(await screen.findByRole('button', { name: 'Return report' }))
  await userEvent.type(screen.getByLabelText(/^Reason/), 'Keep me')
  fireEvent.change(screen.getByLabelText('Deadline'), { target: { value: '2099-01-10' } })
  await userEvent.click(screen.getByRole('button', { name: 'Return report' }))
  await userEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Return report' }))
  expect((await within(await region('Decision')).findByRole('alert')).textContent).toContain('did not confirm')
  expect((screen.getByLabelText(/^Reason/) as HTMLTextAreaElement).value).toBe('Keep me')
})

test('the person who submitted the report gets no buttons, and a stored decision is shown', async () => {
  me = { id: 'u-ea', role: 'AE_AEE' }
  const { unmount } = open()
  expect((await region('Decision')).textContent).toContain('You submitted this report')
  expect(screen.queryByRole('button', { name: 'Accept report' })).toBeNull()
  unmount()
  review.state = 'Returned'; review.decision = { result: 'Returned', decidedBy: 'Other officer', decidedAt: '2026-12-30T06:00:00Z', reason: 'Blurred', deadline: '2027-01-02' }
  open()
  expect((await region('Decision')).textContent).toContain('Returned by Other officer, 30 Dec 2026, 11:30 amReason: BlurredDeadline: 2 Jan 2027')
})
