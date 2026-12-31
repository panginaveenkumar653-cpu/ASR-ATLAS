process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://localhost/asr_atlas_test';
const test = require('node:test');
const assert = require('node:assert/strict');
const { buildFilter } = require('../src/atlas/filters');
const { makeSearchQuery } = require('../src/atlas/service');

test('one Atlas filter builder parameterizes conditions and keeps a stable layer selection', () => {
  const filter = buildFilter({
    layer: 'habitations',
    mandalId: '12',
    status: 'In progress',
    no_linked_work: 'true',
  }, { id: '42', role: 'EA' });

  assert.deepEqual(filter.layers, ['habitations']);
  assert.match(filter.whereByLayer.habitations, /atlas_gp\.mandal_id = \$1/);
  assert.match(filter.whereByLayer.habitations, /NOT EXISTS/);
  assert.match(filter.whereByLayer.habitations, /atlas_fw\.app_status = \$4/);
  assert.match(filter.whereByLayer.roads, /WHERE atlas_r\.mandal_id = \$2/);
  assert.deepEqual(filter.values, ['12', '12', '12', 'In progress', '42']);
});

test('Atlas filters reject unknown keys and role-inappropriate test inclusion', () => {
  assert.throws(
    () => buildFilter({ misspelledFilter: '1' }, { id: '1', role: 'DISTRICT_OFFICER' }),
    { statusCode: 400 },
  );
  assert.throws(
    () => buildFilter({ includeTest: 'true' }, { id: '1', role: 'DISTRICT_OFFICER' }),
    { statusCode: 403 },
  );
  assert.throws(
    () => buildFilter(
      { layer: 'habitations', no_road_work: 'true' },
      { id: '1', role: 'DISTRICT_OFFICER' },
    ),
    { statusCode: 400 },
  );
});

test('No linked work and no road work generate distinct NOT EXISTS predicates', () => {
  const linked = buildFilter({
    layer: 'habitations',
    no_linked_work: 'true',
  }, { id: '8', role: 'DISTRICT_OFFICER' });
  const road = buildFilter({
    layer: 'roads',
    no_road_work: 'true',
  }, { id: '8', role: 'DISTRICT_OFFICER' });

  assert.match(linked.whereByLayer.habitations, /work_habitations/);
  assert.match(linked.whereByLayer.habitations, /NOT EXISTS/);
  assert.match(road.whereByLayer.roads, /atlas_fw\.road_id = atlas_r\.id/);
  assert.match(road.whereByLayer.roads, /NOT EXISTS/);
});

test('search treats SQL wildcard characters as literal search text', () => {
  const query = makeSearchQuery(
    { q: 'road%_\\id' },
    { id: '8', role: 'DISTRICT_OFFICER' },
  );
  assert.deepEqual(query.values.slice(0, 3), [
    'road%_\\id',
    'road\\%\\_\\\\id%',
    '%road\\%\\_\\\\id%',
  ]);
  assert.match(query.sql, /ILIKE \$3 ESCAPE/);
  assert.doesNotMatch(query.sql, /road%_\\id/);
});

test('search accepts the shared Atlas filters and applies their filtered record CTE', () => {
  const query = makeSearchQuery(
    { q: 'sample', layer: 'roads', mandalId: '12' },
    { id: '8', role: 'DISTRICT_OFFICER' },
  );
  assert.match(query.sql, /atlas_r\.mandal_id = \$2/);
  assert.match(query.sql, /filtered_ids atlas_search_fi/);
  assert.equal(query.values[0], '12');
});
