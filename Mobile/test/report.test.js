import assert from 'node:assert/strict'
import { test } from 'node:test'
import { toBase64 } from '../src/logic/base64.js'
import { distanceFlag, distanceMetres } from '../src/logic/distance.js'
import { BLANK_FORM, buildReport, findMistakes } from '../src/logic/report.js'

const here = { latitude: 0, longitude: 0, accuracyMetres: 10 }
const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1, `${actual} is not about ${expected}`)

test('distance to a building point and to the nearest part of a road', () => {
  near(distanceMetres(here, { type: 'Point', coordinates: [0, 0.001] }), 111.2)
  // The ends are far away, but the middle passes 111 m from the phone.
  near(distanceMetres(here, { type: 'LineString', coordinates: [[-0.01, 0.001], [0.01, 0.001]] }), 111.2)
  near(distanceMetres(here, { type: 'MultiLineString', coordinates: [[[1, 1], [1, 2]], [[0.002, 0], [0.002, 1]]] }), 222.4)
  near(distanceMetres({ latitude: 60, longitude: 0 }, { type: 'Point', coordinates: [0.001, 60] }), 55.6)
  assert.equal(distanceMetres(null, { type: 'Point', coordinates: [0, 0] }), null)
  assert.equal(distanceMetres(here, null), null)
})

test('the flag allows for GPS error and is not guessed without a limit', () => {
  assert.equal(distanceFlag(105, 10, 100), 'near')
  assert.equal(distanceFlag(150, 10, 100), 'far')
  assert.equal(distanceFlag(150, 10, null), 'not_checked')
  assert.equal(distanceFlag(null, 10, 100), 'not_checked')
})

test('the form asks for a reason when nothing changed', () => {
  const form = { ...BLANK_FORM, stage: 'Base', progress: '40', nextAction: 'Continue' }
  assert.deepEqual(Object.keys(findMistakes(form)), ['workDone'])
  assert.deepEqual(Object.keys(findMistakes({ ...form, nothingChanged: true })), ['noChangeReason'])
  assert.deepEqual(findMistakes({ ...form, nothingChanged: true, noChangeReason: 'Rain' }), {})
  assert.ok(findMistakes({ ...form, progress: '101' }).progress)
  assert.ok(findMistakes({ ...form, quantities: [{ item: 'Sand', quantity: '', unit: 'm3' }] }).quantities)
})

test('empty answers and missing GPS become null, never zero', () => {
  const report = buildReport({
    form: { ...BLANK_FORM, stage: 'Base', progress: '0', workDone: 'Sample', nextAction: 'Next' },
    capture: { recordedAt: 'T', utcOffsetMinutes: 330, photoSha256: 'x', isBaseline: true, location: null },
    work: { stableId: 'W', geometry: { type: 'Point', coordinates: [0, 0] } }, viewpoint: { viewpointId: 'V', lastPhoto: null },
    user: { userId: 'U' }, limitMetres: 100, isTest: true,
  })
  assert.deepEqual([report.expenditureRupees, report.bottleneck, report.location, report.distanceMetres, report.replacesReportId], [null, null, null, null, null])
  assert.equal(report.progressPercent, 0)
  assert.equal(report.distanceFlag, 'not_checked')
  assert.equal(report.isTest, true)
})

test('base64 matches the standard for every length', () => {
  for (const length of [0, 1, 2, 3, 100]) {
    const bytes = Uint8Array.from({ length }, (_, i) => (i * 37) % 256)
    assert.equal(toBase64(bytes), Buffer.from(bytes).toString('base64'))
  }
})
