import fs from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

type JsonObject = Record<string, unknown>;

function isObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function collectFeatureRows(value: unknown): JsonObject[] {
  if (Array.isArray(value)) {
    return value.filter(isObject);
  }
  if (isObject(value) && Array.isArray(value.features)) {
    return value.features.filter(isObject);
  }
  return [];
}

function propertyNames(rows: JsonObject[]): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    const properties = isObject(row.properties) ? row.properties : row;
    for (const name of Object.keys(properties)) {
      names.add(name);
    }
  }
  return [...names].sort();
}

function summarizeProperty(rows: JsonObject[], name: string): unknown {
  let nonNull = 0;
  let nullCount = 0;
  const distinct = new Map<string, number>();
  for (const row of rows) {
    const properties = isObject(row.properties) ? row.properties : row;
    const value = properties[name];
    if (value === null || value === undefined || value === '') {
      nullCount += 1;
      continue;
    }
    nonNull += 1;
    if (
      typeof value === 'string'
      || typeof value === 'number'
      || typeof value === 'boolean'
    ) {
      const key = String(value);
      if (key.length <= 200) {
        distinct.set(key, (distinct.get(key) || 0) + 1);
      }
    }
  }
  const isStatusOrType = /(status|type|condition|department|access|doli)/i.test(name);
  return {
    nonNull,
    nullCount,
    ...(isStatusOrType
      ? {
          distinct: [...distinct.entries()]
            .sort(([left], [right]) => left.localeCompare(right))
            .map(([value, count]) => ({ value, count })),
        }
      : {}),
  };
}

function geometryTypes(rows: JsonObject[]): Record<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const geometry = row.geometry;
    if (isObject(geometry) && typeof geometry.type === 'string') {
      counts.set(geometry.type, (counts.get(geometry.type) || 0) + 1);
    } else {
      counts.set('missing', (counts.get('missing') || 0) + 1);
    }
  }
  return Object.fromEntries(
    [...counts.entries()].sort(([left], [right]) => left.localeCompare(right)),
  );
}

function validJsonObject(value: unknown): JsonObject | null {
  return isObject(value) ? value : null;
}

async function inspectFile(filePath: string): Promise<Record<string, unknown>> {
  const absolute = path.resolve(filePath);
  const text = await fs.readFile(absolute, 'utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new Error(
      `Cannot parse JSON file ${path.basename(absolute)}: ${
        error instanceof Error ? error.message : 'invalid JSON'
      }`,
      { cause: error },
    );
  }
  const root = validJsonObject(parsed);
  if (root === null) {
    throw new Error(`GeoJSON root must be an object: ${path.basename(absolute)}`);
  }
  if (root.type !== 'FeatureCollection' || !Array.isArray(root.features)) {
    throw new Error(`Expected GeoJSON FeatureCollection: ${path.basename(absolute)}`);
  }
  const rows = collectFeatureRows(root);
  const names = propertyNames(rows);
  const properties = Object.fromEntries(
    names.map((name) => [name, summarizeProperty(rows, name)]),
  );
  return {
    file: path.basename(absolute),
    featureCount: rows.length,
    propertyNames: names,
    properties,
    geometryTypes: geometryTypes(rows),
  };
}

function usage(): string {
  return 'Usage: npm run inspect -- <habitations.geojson> <roads.geojson> <structures.geojson>';
}

async function main(): Promise<void> {
  const inputs = process.argv.slice(2);
  if (inputs.length !== 3) {
    throw new Error(usage());
  }
  const report: Record<string, unknown>[] = [];
  for (const input of inputs) {
    report.push(await inspectFile(input));
  }
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

main().catch((error: unknown) => {
  const message = error instanceof Error ? error.message : 'Inspection failed';
  process.stderr.write(`${message}\n`);
  process.exitCode = 1;
});
