import { distanceFlag, distanceMetres } from './distance.js'

export const BLANK_FORM = {
  stage: '', progress: '', expenditure: '', nothingChanged: false, noChangeReason: '',
  workDone: '', bottleneck: '', nextAction: '', quantities: [],
}
const isNumber = (text) => /^\d+(\.\d+)?$/.test(text.trim())

export function findMistakes(form) {
  const mistakes = {}
  if (!form.stage.trim()) mistakes.stage = 'Enter the stage.'
  if (!isNumber(form.progress) || Number(form.progress) > 100) mistakes.progress = 'Enter progress from 0 to 100.'
  if (form.expenditure.trim() && !isNumber(form.expenditure)) mistakes.expenditure = 'Enter an amount in rupees, or leave it empty.'
  if (form.nothingChanged && !form.noChangeReason.trim()) mistakes.noChangeReason = 'Say why nothing changed.'
  if (!form.nothingChanged && !form.workDone.trim()) mistakes.workDone = 'Enter the work done, or tick "Nothing changed".'
  if (!form.nextAction.trim()) mistakes.nextAction = 'Enter the next action.'
  if (form.quantities.some(({ item, quantity, unit }) => !item.trim() || !isNumber(quantity) || !unit.trim())) {
    mistakes.quantities = 'Each quantity needs an item, a number and a unit.'
  }
  return mistakes
}

const textOrNull = (text) => text.trim() || null

// Empty answers are sent as null. Nothing is filled in for the engineer.
export function buildReport({ form, capture, work, viewpoint, user, limitMetres, replacesReportId, isTest }) {
  const metres = distanceMetres(capture.location, work.geometry)
  return {
    workId: work.stableId,
    viewpointId: viewpoint?.viewpointId ?? null,
    userId: user.userId,
    recordedAt: capture.recordedAt,
    utcOffsetMinutes: capture.utcOffsetMinutes,
    photoSha256: capture.photoSha256,
    isBaseline: capture.isBaseline,
    comparedWithPhotoId: viewpoint?.lastPhoto?.photoId ?? null,
    location: capture.location,
    distanceMetres: metres === null ? null : Math.round(metres),
    distanceFlag: distanceFlag(metres, capture.location?.accuracyMetres, limitMetres),
    stage: form.stage.trim(),
    progressPercent: Number(form.progress),
    expenditureRupees: form.expenditure.trim() ? Number(form.expenditure) : null,
    quantities: form.quantities.map(({ item, quantity, unit }) => ({ item: item.trim(), quantity: Number(quantity), unit: unit.trim() })),
    workDone: form.nothingChanged ? null : textOrNull(form.workDone),
    noChangeReason: form.nothingChanged ? textOrNull(form.noChangeReason) : null,
    bottleneck: textOrNull(form.bottleneck),
    nextAction: form.nextAction.trim(),
    replacesReportId: replacesReportId ?? null,
    isTest,
  }
}
