const { HttpError } = require('../errors');

const FILTER_NAMES = [
  'mandalId',
  'gpId',
  'departmentId',
  'workTypeId',
  'grantId',
  'year',
  'contractorId',
  'officerId',
  'status',
];

function parseSharedFilters(query) {
  const filters = {};

  for (const name of FILTER_NAMES) {
    const value = query[name];
    if (value === undefined) {
      continue;
    }
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 100) {
      throw new HttpError(400, `${name} must be a non-empty string of at most 100 characters`);
    }
    filters[name] = value.trim();
  }

  return filters;
}

function buildSharedWhere(filters, columnMap) {
  const conditions = [];
  const values = [];

  for (const [name, value] of Object.entries(filters)) {
    if (!FILTER_NAMES.includes(name)) {
      throw new Error(`Unsupported shared filter: ${name}`);
    }
    const column = columnMap[name];
    if (
      typeof column !== 'string'
      || !/^[A-Za-z_][A-Za-z0-9_]*(?:\.[A-Za-z_][A-Za-z0-9_]*){0,2}$/.test(column)
    ) {
      throw new Error(`A verified SQL column mapping is required for ${name}`);
    }

    values.push(value);
    conditions.push(`${column} = $${values.length}`);
  }

  return {
    whereSql: conditions.length ? `WHERE ${conditions.join(' AND ')}` : '',
    values,
  };
}

module.exports = { FILTER_NAMES, buildSharedWhere, parseSharedFilters };
