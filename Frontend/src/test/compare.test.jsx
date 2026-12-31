// The replies below are made-up samples used only by tests. The app never loads them.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { expect, test, vi } from 'vitest'
import { isComparison } from '../api/checks.js'
import App from '../App.jsx'
import { checkMessage, gapInDays } from '../compare/words.js'

const photo = (photoId, takenAt, viewpointId = 'V1') => ({ photoId, viewpointId, takenAt, url: `/${photoId}.jpg` })
const ai = {
  result: 'visible_progress', component: 'Culvert', visible_evidence: ['Sample evidence'], region: 'Left side', not_visible: 'Foundation',
  uncertainty: 'medium', reason: 'Sample reason', quantity_mismatch: false, model: 'sample-model', version: 'v1', time: '2027-01-02T06:00:00Z',
}
const done = {
  comparisonId: 'C1', viewpointName: 'Start', state: 'done', checks: [], ai, failure: null, humanDecision: null, canDecide: true,
  earlierPhoto: photo('A', '2026-12-19T05:00:00Z'), laterPhoto: photo('B', '2027-01-02T04:00:00Z'),
}
let data
let calls
async function open(comparison) {
  data = comparison
  calls = []
  vi.stubGlobal('fetch', vi.fn(async (url, options) => {
    calls.push({ method: options.method, url, body: options.body })
    if (url.endsWith('/session')) return new Response(JSON.stringify({ userId: 'U7', name: 'Sample AE', role: 'reviewer', allAreas: true, areas: [] }))
    return data ? new Response(JSON.stringify(data)) : new Response('{}', { status: 503 })
  }))
  render(<MemoryRouter initialEntries={['/comparisons/C1']}><App /></MemoryRouter>)
  await screen.findByRole('heading', { name: /Photos from/ })
}
const change = async (next) => {
  data = next
  act(() => globalThis.liveSocket.receive('changed', { kind: 'comparison', id: 'C1' }))
}

test('two weeks apart: both dates, the real gap and every AI field are shown', async () => {
  await open(done)
  expect(screen.getByText('14 days')).toBeTruthy()
  for (const text of ['Visible progress', 'Culvert', 'Sample evidence', 'Left side', 'Foundation', 'medium', 'Sample reason', 'None noticed', 'sample-model', 'v1']) {
    expect(screen.getByText(text), text).toBeTruthy()
  }
  fireEvent.click(screen.getByRole('button', { name: 'Slider' }))
  fireEvent.change(screen.getByLabelText('Move to compare'), { target: { value: '20' } })
  expect(document.querySelector('.slider-top').style.clipPath).toContain('80%')
})

test('baseline: one photo, no AI panel, no decision', async () => {
  await open({ ...done, state: 'baseline', earlierPhoto: null, ai: null })
  expect(screen.getByText('Baseline saved')).toBeTruthy()
  expect(screen.queryByText('What the AI says')).toBeNull()
  expect(screen.queryByText('Save my decision')).toBeNull()
})

test('cannot compare is a clear result', async () => {
  await open({ ...done, ai: { ...ai, result: 'cannot_compare', reason: 'Fog' } })
  expect(screen.getByText('Cannot compare')).toBeTruthy()
  expect(screen.getByText('Fog')).toBeTruthy()
})

test('AI failure explains itself and the engineer can still decide', async () => {
  await open({ ...done, state: 'failed', ai: null, failure: { code: 'timeout', lastTriedAt: null } })
  expect(screen.getByText('AI check failed')).toBeTruthy()
  expect(screen.getByText(/took too long.*photos and the report are safe/)).toBeTruthy()
  expect(screen.getByRole('button', { name: 'Save my decision' })).toBeTruthy()
})

test('possible damage asks for inspection, leaves progress alone and pre-selects nothing', async () => {
  await open({ ...done, ai: { ...ai, result: 'possible_damage' } })
  expect(screen.getByText(/Reported progress has not been changed/)).toBeTruthy()
  expect(screen.getAllByRole('radio').some((radio) => radio.checked)).toBe(false)
  fireEvent.click(screen.getByLabelText('Inspect the site'))
  fireEvent.change(screen.getByLabelText('What did you see?'), { target: { value: 'Crack' } })
  fireEvent.click(screen.getByRole('button', { name: 'Save my decision' }))
  await waitFor(() => expect(calls.some(({ method }) => method === 'POST')).toBe(true))
  expect(JSON.parse(calls.find(({ method }) => method === 'POST').body)).toEqual({ decision: 'inspection_requested', note: 'Crack', aiResultSeen: 'possible_damage' })
})

test('AI percentages are hidden', async () => {
  await open({ ...done, ai: { ...ai, reason: 'About 60 % complete', uncertainty: 0.2 } })
  expect(screen.queryByText(/60/)).toBeNull()
  expect(screen.getAllByText(/Hidden: the AI gave a percentage/)).toHaveLength(2)
})

test('photos from different viewpoints are never shown as a comparison', async () => {
  await open({ ...done, earlierPhoto: photo('A', '2026-12-19T05:00:00Z', 'V2') })
  expect(screen.getByText(/different viewpoints/)).toBeTruthy()
  expect(screen.queryByRole('img')).toBeNull()
})

test('a live message updates the page without losing typed text', async () => {
  await open({ ...done, state: 'failed', ai: null, failure: null })
  act(() => globalThis.liveSocket.receive('connect'))
  expect(globalThis.liveSocket.sent).toContainEqual(['watch', { kind: 'comparison', id: 'C1' }])
  fireEvent.change(screen.getByLabelText('What did you see?'), { target: { value: 'Half typed' } })
  await change(done)
  expect(await screen.findByText('Visible progress')).toBeTruthy()
  expect(screen.getByLabelText('What did you see?').value).toBe('Half typed')
  expect(screen.getByText(/Live updates on/)).toBeTruthy()
})

test('if an update cannot load, the old result stays and is marked as possibly out of date', async () => {
  await open(done)
  await change(null)
  expect(await screen.findByText(/may be out of date/)).toBeTruthy()
  expect(screen.getByText('Visible progress')).toBeTruthy()
})

test('similar photos are rejected only when identical', () => {
  expect(checkMessage({ code: 'identical_photo' })[0]).toMatch(/rejected/)
  expect(checkMessage({ code: 'near_duplicate', sameVisit: true })[1]).toMatch(/another side/)
  expect(checkMessage({ code: 'near_duplicate', sameVisit: false })[1]).toMatch(/not rejected. Sent to the reviewer/)
  for (const code of ['wrong_viewpoint', 'blurry', 'too_dark', 'gps_flag', 'compass_flag']) expect(checkMessage({ code })[0]).not.toBe('Photo check')
})

test('day gap uses the calendar in India; an unknown AI result is refused', () => {
  expect(gapInDays('2027-01-01T18:00:00Z', '2027-01-01T19:00:00Z')).toBe(1) // midnight in India passes
  expect(gapInDays('2027-01-01T05:00:00Z', null)).toBeNull()
  expect(gapInDays('2027-01-08T05:00:00Z', '2027-01-01T05:00:00Z')).toBe(-7)
  expect(isComparison({ ...done, ai: { result: 'great' } })).toBe(false)
})
