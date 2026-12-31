const test = require('node:test');
const assert = require('node:assert/strict');
const {
  accessDecisionInputSchema,
  accessDecisionRequestHash,
  nearbyKmSchema,
} = require('../src/habitations/schema');

const baseInput = {
  clientDecisionUuid: '80efdd1d-f070-4bfc-becb-56f2edbdafc0',
  access: 'Confirmed unconnected',
};

test('access decisions accept a real zero distance and paired coordinates', () => {
  const parsed = accessDecisionInputSchema.parse({
    ...baseInput,
    latitude: 17.7123,
    longitude: 82.9981,
    distanceMeters: 0,
  });

  assert.equal(parsed.distanceMeters, 0);
  assert.equal(parsed.latitude, 17.7123);
  assert.equal(parsed.longitude, 82.9981);
});

test('access decisions reject one coordinate without its pair', () => {
  assert.equal(
    accessDecisionInputSchema.safeParse({
      ...baseInput,
      latitude: 17.7123,
    }).success,
    false,
  );
});

test('access decision hashes are stable but bound to the habitation and actor', () => {
  const parsed = accessDecisionInputSchema.parse(baseInput);
  const hash = accessDecisionRequestHash(parsed, '12', '7');

  assert.equal(accessDecisionRequestHash(parsed, '12', '7'), hash);
  assert.notEqual(accessDecisionRequestHash(parsed, '13', '7'), hash);
  assert.notEqual(accessDecisionRequestHash(parsed, '12', '8'), hash);
});

test('access decisions reject undeclared request fields', () => {
  assert.equal(
    accessDecisionInputSchema.safeParse({
      ...baseInput,
      role: 'DISTRICT_OFFICER',
    }).success,
    false,
  );
});

test('nearby distance accepts only the four documented radii', () => {
  assert.deepEqual(['1', '3', '5', '10'].map((value) => nearbyKmSchema.parse(value)), [
    1,
    3,
    5,
    10,
  ]);
  assert.equal(nearbyKmSchema.safeParse('2').success, false);
  assert.equal(nearbyKmSchema.safeParse(undefined).success, false);
});
