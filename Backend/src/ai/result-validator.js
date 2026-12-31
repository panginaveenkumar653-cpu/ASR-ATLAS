const ALLOWED_RESULTS = new Set([
  'visible_progress',
  'no_visible_change',
  'possible_damage',
  'cannot_compare',
]);

const ALLOWED_UNCERTAINTIES = new Set(['low', 'medium', 'high']);

function validateAiResult(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('AI result must be a JSON object');
  }
  const keys = [
    'result',
    'component',
    'visible_evidence',
    'region',
    'not_visible',
    'uncertainty',
    'reason',
    'quantity_mismatch',
  ];
  if (
    Object.keys(value).length !== keys.length
    || keys.some((key) => !Object.hasOwn(value, key))
  ) {
    throw new Error('AI result has missing or extra fields');
  }
  if (!ALLOWED_RESULTS.has(value.result)) {
    throw new Error('AI result value is invalid');
  }
  if (typeof value.component !== 'string') {
    throw new Error('AI component must be a string');
  }
  if (
    !Array.isArray(value.visible_evidence)
    || value.visible_evidence.some((item) => typeof item !== 'string')
  ) {
    throw new Error('AI visible_evidence must be a string array');
  }
  if (typeof value.region !== 'string') {
    throw new Error('AI region must be a string');
  }
  if (
    !Array.isArray(value.not_visible)
    || value.not_visible.some((item) => typeof item !== 'string')
  ) {
    throw new Error('AI not_visible must be a string array');
  }
  if (!ALLOWED_UNCERTAINTIES.has(value.uncertainty)) {
    throw new Error('AI uncertainty value is invalid');
  }
  if (typeof value.reason !== 'string' || typeof value.quantity_mismatch !== 'string') {
    throw new Error('AI reason and quantity_mismatch must be strings');
  }
  return value;
}

function parseAiResult(text) {
  const cleaned = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  return validateAiResult(JSON.parse(cleaned));
}

module.exports = { parseAiResult, validateAiResult };
