const { randomBytes } = require('node:crypto');
process.env.DATABASE_URL = 'postgres://localhost/asr_atlas_test';
process.env.JWT_SECRET = randomBytes(48).toString('base64');

const test = require('node:test');
const assert = require('node:assert/strict');
const ExcelJS = require('exceljs');
const { getConfig } = require('../src/config');
const { buildSharedWhere, parseSharedFilters } = require('../src/filters/shared-filters');
const { createCsv, createXlsxBuffer } = require('../src/exports/safe-exports');

test('parses the shared filter contract and builds parameterized conditions', () => {
  const filters = parseSharedFilters({
    mandalId: ' 17 ',
    status: 'In Progress',
    ignored: 'not a shared filter',
  });
  const mapping = {
    mandalId: 'm.id',
    status: 'work.status',
  };
  const expected = {
    whereSql: 'WHERE m.id = $1 AND work.status = $2',
    values: ['17', 'In Progress'],
  };

  for (const consumer of ['map', 'count', 'list', 'export']) {
    assert.deepEqual(buildSharedWhere(filters, mapping), expected, consumer);
  }
});

test('requires verified column mappings and rejects SQL fragments', () => {
  const filters = parseSharedFilters({ officerId: '5' });
  assert.throws(() => buildSharedWhere(filters, {}), /verified SQL column mapping/);
  assert.throws(
    () => buildSharedWhere(filters, { officerId: 'officer_id; DROP TABLE users' }),
    /verified SQL column mapping/,
  );
  assert.throws(() => parseSharedFilters({ year: ['2026', '2027'] }), { statusCode: 400 });
});

test('CSV export neutralizes formulas and preserves null and zero distinctly', () => {
  const csv = createCsv(
    [{ text: '  =1+1', count: 0, missing: null }],
    [
      { key: 'text', header: 'Text' },
      { key: 'count', header: 'Count' },
      { key: 'missing', header: 'Missing' },
    ],
  );

  assert.equal(csv, '"Text","Count","Missing"\r\n"\'  =1+1","0",""');
});

test('CSV export can add UTF-8 BOM, filter metadata, and the missing-value label', () => {
  const csv = createCsv(
    [{ text: '=SUM(A1:A2)', missing: null }],
    [
      { key: 'text', header: 'Text' },
      { key: 'missing', header: 'Missing' },
    ],
    {
      bom: true,
      metadata: [['Filters', '{"layer":"roads"}'], ['Total', 1]],
      nullLabel: 'Not recorded',
    },
  );

  assert.equal(csv.charCodeAt(0), 0xFEFF);
  assert.ok(csv.includes('"Filters","{""layer"":""roads""}"'));
  assert.ok(csv.includes('"Text","Missing"\r\n"\'=SUM(A1:A2)","Not recorded"'));
});

test('XLSX export writes formula-like strings as text and keeps null/zero values', async () => {
  const buffer = await createXlsxBuffer(
    [{ text: '=1+1', count: 0, missing: null }],
    [
      { key: 'text', header: 'Text' },
      { key: 'count', header: 'Count' },
      { key: 'missing', header: 'Missing' },
    ],
  );
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);
  const worksheet = workbook.getWorksheet('Export');

  assert.equal(worksheet.getCell('A2').value, "'=1+1");
  assert.equal(worksheet.getCell('A2').formula, undefined);
  assert.equal(worksheet.getCell('B2').value, 0);
  assert.equal(worksheet.getCell('C2').value, null);
});

test('road access distance is configurable while motorable types have no guessed default', () => {
  const oldDistance = process.env.ROAD_ACCESS_DISTANCE_METERS;
  const oldRoadTypes = process.env.MOTORABLE_ROAD_TYPES;
  process.env.ROAD_ACCESS_DISTANCE_METERS = '350';
  delete process.env.MOTORABLE_ROAD_TYPES;
  try {
    const config = getConfig();
    assert.equal(config.roadAccessDistanceMeters, 350);
    assert.deepEqual(config.motorableRoadTypes, []);
  } finally {
    if (oldDistance === undefined) {
      delete process.env.ROAD_ACCESS_DISTANCE_METERS;
    } else {
      process.env.ROAD_ACCESS_DISTANCE_METERS = oldDistance;
    }
    if (oldRoadTypes === undefined) {
      delete process.env.MOTORABLE_ROAD_TYPES;
    } else {
      process.env.MOTORABLE_ROAD_TYPES = oldRoadTypes;
    }
  }
});
