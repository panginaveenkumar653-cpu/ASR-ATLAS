const ExcelJS = require('exceljs');

function safeText(value) {
  if (/^[\t\r\n ]*[=+\-@]/.test(value)) {
    return `'${value}`;
  }
  return value;
}

function cellValue(value) {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return safeText(value);
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    if (typeof value === 'number' && !Number.isFinite(value)) {
      throw new TypeError('Export values must be finite numbers');
    }
    return value;
  }
  throw new TypeError('Export values must be strings, finite numbers, booleans, or null');
}

function csvCell(value, nullLabel) {
  const safeValue = value === null || value === undefined
    ? (typeof nullLabel === 'string' ? safeText(nullLabel) : null)
    : cellValue(value);
  if (safeValue === null) {
    return '""';
  }
  return `"${String(safeValue).replace(/"/g, '""')}"`;
}

function createCsvRow(row, columns, options = {}) {
  const { nullLabel = null } = options;
  return columns.map((column) => csvCell(row[column.key], nullLabel)).join(',');
}

function createCsv(rows, columns, options = {}) {
  if (!Array.isArray(rows) || !Array.isArray(columns) || columns.length === 0) {
    throw new TypeError('CSV export requires rows and at least one column');
  }
  const { bom = false, metadata = [], nullLabel = null } = options;
  if (!Array.isArray(metadata) || (nullLabel !== null && typeof nullLabel !== 'string')) {
    throw new TypeError('CSV metadata must be an array');
  }
  const metadataLines = metadata.map((entry) => {
    if (!Array.isArray(entry) || entry.length !== 2) {
      throw new TypeError('Each CSV metadata entry must contain a label and value');
    }
    const cells = columns.map(() => '""');
    cells[0] = csvCell(entry[0], nullLabel);
    if (cells.length > 1) cells[1] = csvCell(entry[1], nullLabel);
    return cells.join(',');
  });
  const header = columns.map((column) => csvCell(column.header, nullLabel)).join(',');
  const lines = rows.map((row) => createCsvRow(row, columns, { nullLabel }));
  const output = [...metadataLines, header, ...lines].join('\r\n');
  return `${bom ? '\uFEFF' : ''}${output}`;
}

async function createXlsxBuffer(rows, columns) {
  if (!Array.isArray(rows) || !Array.isArray(columns) || columns.length === 0) {
    throw new TypeError('Excel export requires rows and at least one column');
  }

  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Export');
  worksheet.addRow(columns.map((column) => cellValue(column.header)));
  for (const row of rows) {
    worksheet.addRow(columns.map((column) => cellValue(row[column.key])));
  }
  return Buffer.from(await workbook.xlsx.writeBuffer());
}

module.exports = { createCsv, createCsvRow, createXlsxBuffer };
