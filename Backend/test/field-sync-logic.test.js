const test = require('node:test');
const assert = require('node:assert/strict');
const {
  classifyGps,
  contentHash,
  parseDeviceTimestamp,
  reportingWeekBounds,
} = require('../src/routes/field-sync-logic');

test('GPS classification accounts for accuracy around the configured boundary', () => {
  const limitMeters = 50;
  const fixed = { limitMeters, hasFix: true, hasMappedLocation: true };
  assert.equal(classifyGps({ ...fixed, distanceMeters: 20, accuracyMeters: 10 }), 'ok');
  assert.equal(classifyGps({ ...fixed, distanceMeters: 70, accuracyMeters: 10 }), 'mismatch');
  assert.equal(classifyGps({ ...fixed, distanceMeters: 55, accuracyMeters: 10 }), 'uncertain');
  assert.equal(classifyGps({
    ...fixed,
    distanceMeters: 5,
    accuracyMeters: 1,
    hasMappedLocation: false,
  }), 'not_available');
  assert.equal(classifyGps({
    ...fixed,
    distanceMeters: 5,
    accuracyMeters: 1,
    hasFix: false,
  }), 'not_available');
});

test('reporting week honors app-configured weekday, hour, and Asia/Kolkata', () => {
  const config = { startDay: 3, startHour: 18, timeZone: 'Asia/Kolkata' };
  const beforeStart = reportingWeekBounds(new Date('2025-01-08T11:00:00.000Z'), config);
  assert.equal(beforeStart.startDate, '2025-01-01');
  assert.equal(beforeStart.endDate, '2025-01-07');
  assert.equal(beforeStart.start.toISOString(), '2025-01-01T12:30:00.000Z');

  const afterStart = reportingWeekBounds(new Date('2025-01-08T13:00:00.000Z'), config);
  assert.equal(afterStart.startDate, '2025-01-08');
  assert.equal(afterStart.endDate, '2025-01-14');
});

test('device timestamps accept local time with an explicit zone and reject invalid dates', () => {
  assert.equal(
    parseDeviceTimestamp('2025-01-01T18:00:00', 'Asia/Kolkata').toISOString(),
    '2025-01-01T12:30:00.000Z',
  );
  assert.equal(parseDeviceTimestamp('2025-02-30T12:00:00', 'Asia/Kolkata'), null);
});

test('report content hashes ignore object key ordering but detect changed values', () => {
  assert.equal(contentHash({ status: 'Ongoing', progress: 10 }), contentHash({
    progress: 10,
    status: 'Ongoing',
  }));
  assert.notEqual(contentHash({ status: 'Ongoing' }), contentHash({ status: 'Stalled' }));
});
