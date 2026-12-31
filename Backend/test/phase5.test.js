const test = require('node:test');
const assert = require('node:assert/strict');
const { parseAiResult, validateAiResult } = require('../src/ai/result-validator');

test('strictly validates the AI comparison JSON contract', () => {
  const result = parseAiResult(JSON.stringify({
    result: 'visible_progress',
    component: 'road layer',
    visible_evidence: ['fresh aggregate visible'],
    region: 'north side',
    not_visible: ['south shoulder'],
    uncertainty: 'medium',
    reason: 'The two fixed-viewpoint photos show a change.',
    quantity_mismatch: '',
  }));

  assert.equal(result.result, 'visible_progress');
  assert.equal(validateAiResult(result).uncertainty, 'medium');
});

test('rejects extra fields, invalid results and invalid uncertainty', () => {
  assert.throws(() => validateAiResult({
    result: 'visible_progress',
    component: '',
    visible_evidence: [],
    region: '',
    not_visible: [],
    uncertainty: 'medium',
    reason: '',
    quantity_mismatch: '',
    progressPercent: 75,
  }), /missing or extra fields/);

  assert.throws(() => validateAiResult({
    result: 'made_up',
    component: '',
    visible_evidence: [],
    region: '',
    not_visible: [],
    uncertainty: 'low',
    reason: '',
    quantity_mismatch: '',
  }), /invalid/);
});

test('possible damage never creates a progress percentage', () => {
  const result = parseAiResult(`{
    "result":"possible_damage",
    "component":"bridge",
    "visible_evidence":["crack-like line"],
    "region":"southern bearing",
    "not_visible":[],
    "uncertainty":"high",
    "reason":"Requires physical inspection",
    "quantity_mismatch":""
  }`);
  assert.equal(result.result, 'possible_damage');
  assert.equal(Object.hasOwn(result, 'progressPercent'), false);
});
