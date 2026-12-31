// Invented reports and photos, for tests of the store and of sending.
import type { PhotoRecord } from '../capture/model'
import { emptyForm, type ReportPayload } from '../report/form'
import type { Store } from '../storage/store'

export const samplePhoto = (id: string, workId = 'W1'): PhotoRecord => ({
  clientPhotoUuid: id, workId, viewpointId: `v-${workId}`, viewpointName: 'Front', userId: 'u1', takenAt: '2026-12-31T06:00:00.000Z', timeZone: 'Asia/Kolkata', utcOffsetMinutes: 330,
  location: null, check: { result: 'noFix', distanceMetres: null, limitMetres: null }, needsReview: true, reviewReason: null, compass: null, quality: null, sha256: `hash-${id}`, appVersion: null,
})
export const samplePayload = (id: string, photoIds: string[] = [], extra: Partial<ReportPayload> = {}): ReportPayload => ({
  clientReportUuid: id, workId: 'W1', correctsReportId: null, savedAt: '2026-12-31T06:00:00.000Z', appVersion: null, status: 'In progress', haltedReason: null, actionOwner: null, nothingChanged: false, nothingChangedReason: null,
  stage: 'SAMPLE stage', progressPercent: 50, progressExplanation: null, expenditure: null, quantities: [], workDone: 'SAMPLE work', bottleneck: 'None', nextAction: 'SAMPLE next', nextVisitDate: '2099-01-01', clientPhotoUuids: photoIds, ...extra,
})
/** A report with one photo, saved the way the form saves it. */
export async function saveSample(store: Store, id: string, extra: Partial<ReportPayload> = {}) {
  await store.addPhoto(samplePhoto(`p-${id}`), new Uint8Array([0xff, 0xd8, id.length]))
  await store.saveReport(samplePayload(id, [`p-${id}`], extra), emptyForm)
}
