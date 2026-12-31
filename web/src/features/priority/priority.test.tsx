// The replies are invented and used only by these tests.
import { render, screen, within } from '@testing-library/react'
import { createMemoryRouter, RouterProvider } from 'react-router'
import { beforeEach, expect, test, vi } from 'vitest'
import { routes } from '../../routes/routes'
import AuthProvider from '../auth/AuthProvider'
import { faultOf, missingOf, type PriorityVillage } from './model'

const full: PriorityVillage['reasons'] = { distance: { straightMetres: 740, points: 30 }, doli: { status: 'Sample Doli', points: 25 }, households: { count: 0, points: 0 }, facilities: { phcMetres: 4100, schoolMetres: 420, points: 10 } }
const village = (extra: Partial<PriorityVillage> = {}): PriorityVillage => ({ rank: 1, id: 'H1', name: 'Sample one', gp: 'GP', mandal: 'M', access: 'Suspected unconnected', score: 65, confidence: 'high', reasons: full, ...extra })
const nothing: PriorityVillage['reasons'] = { distance: { straightMetres: null, points: null }, doli: { status: null, points: null }, households: { count: null, points: null }, facilities: { phcMetres: null, schoolMetres: null, points: null } }
const weights = (approved?: boolean | null) => ({ approved, approvedBy: 'Sample officer', approvedAt: '2026-12-30T06:00:00Z', items: [['distance', 40], ['doli', 30], ['households', 20], ['facilities', 10]].map(([factor, weight]) => ({ factor, weight, rule: null })) })
let reply: () => unknown
beforeEach(() => {
  reply = () => ({ weights: weights(false), items: [village(), village({ id: 'H2', name: null, rank: null, score: null, confidence: 'low', reasons: nothing })], total: 2, nextCursor: null })
  vi.stubGlobal('fetch', vi.fn(async (address: string) => {
    const path = address.replace(/^.*\/api\/v1/, '')
    const body = path === '/me' ? { id: 'u1', name: 'Sample', role: 'EE', jurisdiction: null } : path === '/config' ? { releaseVersion: 'r1', cutOffDate: null } : path.startsWith('/access-priority') ? reply() : null
    return body instanceof Response ? body : new Response(JSON.stringify(body ?? {}), { status: body ? 200 : 404 })
  }))
})
const open = () => render(<AuthProvider><RouterProvider router={createMemoryRouter(routes, { initialEntries: ['/access-priority'] })} /></AuthProvider>)
const DRAFT = 'Draft weights, not yet agreed'

test('each village shows its reasons; a missing value is named and is never 0; a real 0 stays 0', async () => {
  open()
  const [first, second] = within(await screen.findByRole('list', { name: 'Villages by access priority' })).getAllByRole('listitem')
  if (!first || !second) throw new Error('No rows')
  expect(first.textContent).toContain('740 m, straight line30 points')
  expect(first.textContent).toContain('Sample Doli25 points')
  expect(first.textContent).toMatch(/00 points/) // 0 households, 0 points
  expect(first.textContent).not.toContain('Not recorded')
  expect(second.textContent).toContain('Confidence: low')
  expect(second.textContent).toContain('Not recorded: distance to a road, Doli status, households, distance to a PHC, distance to a school')
  expect(within(second).getAllByText('Not scored')).toHaveLength(4)
  expect(second.textContent).not.toMatch(/\b0\b/)
})

test.each([[false], [null], [undefined]])('approved: %s keeps the draft label', async (approved) => {
  reply = () => ({ weights: weights(approved), items: [village()], total: 1, nextCursor: null })
  open()
  expect(await screen.findByRole('heading', { name: DRAFT })).toBeTruthy()
  expect(screen.getByRole('listitem').textContent).toContain('Draft score: 65 of 100')
  expect(screen.getByRole('region', { name: DRAFT }).textContent).toMatch(/Distance to a road40%.*Doli status30%.*Households20%/)
})

test('approved weights name who agreed and when', async () => {
  reply = () => ({ weights: weights(true), items: [village()], total: 1, nextCursor: null })
  open()
  expect((await screen.findByRole('region', { name: 'Approved weights' })).textContent).toContain('Approved by Sample officer, 30 Dec 2026')
  expect(screen.queryByText(DRAFT)).toBeNull()
})

test('a score that used a missing value is pointed out', () => {
  expect(faultOf(village())).toBeNull()
  expect(faultOf(village({ reasons: nothing, confidence: 'low' }))).toBeNull()
  expect(faultOf(village({ reasons: { ...full, doli: { status: null, points: 0 } }, confidence: 'low' }))).toContain('Do not use this score')
  const partly = village({ reasons: { ...full, facilities: { phcMetres: 4100, schoolMetres: null, points: 5 } } })
  expect(missingOf(partly)).toEqual(['distance to a school'])
  expect(faultOf(partly)).toContain('confidence says high')
  expect(faultOf({ ...partly, confidence: 'medium' })).toBeNull()
})

test('a list that fails shows an error with Retry and no villages; weights that are left out are refused', async () => {
  reply = () => ({ items: [village()], total: 1, nextCursor: null })
  open()
  expect(await screen.findByText('Unexpected reply from the server')).toBeTruthy()
  expect(screen.getAllByRole('button', { name: 'Retry' }).length).toBeGreaterThan(0)
  expect(screen.queryByText('Sample one')).toBeNull()
})
