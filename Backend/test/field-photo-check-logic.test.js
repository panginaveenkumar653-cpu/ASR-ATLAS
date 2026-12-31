const test = require('node:test');
const assert = require('node:assert/strict');
const {
  angularDifference,
  exactDuplicateResult,
  featureMatchResult,
  imageQualityResults,
  notCheckedResult,
  perceptualMatchFinding,
} = require('../src/field/photo-check-logic');

const settings = {
  blur: 100,
  brightnessMin: 35,
  brightnessMax: 220,
  featureMatches: 8,
  featureRatio: 0.08,
  wrongViewMargin: 0.03,
};

test('exact SHA match is recorded separately from perceptual similarity', () => {
  const exact = exactDuplicateResult('photo-copy');
  assert.equal(exact.finding, 'exact duplicate');
  assert.equal(exact.duplicatePhotoUuid, 'photo-copy');
  assert.equal(exact.status, 'checked');
  assert.equal(exact.limit, 0);
  assert.equal(exactDuplicateResult(null).finding, 'no exact duplicate');
});

test('a resized same-visit image is treated as a near duplicate', () => {
  assert.equal(perceptualMatchFinding({
    sameVisit: true,
    differentViewpoint: false,
    differentWeek: false,
  }).action, 'retake');
});

test('a similar image from another viewpoint in the same visit requests another side', () => {
  assert.equal(perceptualMatchFinding({
    sameVisit: true,
    differentViewpoint: true,
    differentWeek: false,
  }).action, 'ask_for_another_side');
});

test('the same angle in a later week is reviewer information only', () => {
  assert.equal(perceptualMatchFinding({
    sameVisit: false,
    differentViewpoint: false,
    differentWeek: true,
  }).action, 'reviewer_information_only');
});

test('dark and blurred photos are explicitly marked for retake', () => {
  const results = imageQualityResults({
    laplacianVariance: 12,
    brightnessMean: 18,
  }, settings);
  assert.equal(results.blur.retake, true);
  assert.equal(results.brightness.finding, 'too dark');
  assert.equal(results.brightness.retake, true);
  assert.equal(results.blur.checkVersion, 'field-photo-checks-1');
});

test('feature match across viewpoints flags a substantially better wrong side', () => {
  const result = featureMatchResult([
    { viewpointId: 'front', viewpoint: 'front', featureMatches: 80, matchRatio: 0.32 },
    { viewpointId: 'left', viewpoint: 'left', featureMatches: 20, matchRatio: 0.12 },
  ], 'left', settings, 'photo-checks-2');
  assert.equal(result.possibleWrongSide, true);
  assert.equal(result.matchedViewpoint, 'front');
  assert.equal(result.checkVersion, 'photo-checks-2');
});

test('unavailable checks are not represented as passes', () => {
  const result = notCheckedResult('no saved baseline', 8, 'photo-checks-2');
  assert.equal(result.status, 'not checked');
  assert.equal(result.score, null);
  assert.equal(result.limit, 8);
  assert.equal(result.checkVersion, 'photo-checks-2');
});

test('compass difference handles north crossing', () => {
  assert.equal(angularDifference(359, 1), 2);
});
