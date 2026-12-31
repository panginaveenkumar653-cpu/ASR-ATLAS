const { createHash } = require('node:crypto');

function stableStringify(value) {
  if (Array.isArray(value)) {
    return `[${value.map(stableStringify).join(',')}]`;
  }
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).sort().map((key) => (
      `${JSON.stringify(key)}:${stableStringify(value[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}

function contentHash(value) {
  return createHash('sha256').update(stableStringify(value)).digest('hex');
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  return Object.fromEntries(parts.map(({ type, value }) => [type, value]));
}

function zonedLocalToUtc(year, month, day, hour, minute, second, timeZone) {
  const target = Date.UTC(year, month - 1, day, hour, minute, second);
  let guess = target;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    const parts = zonedParts(new Date(guess), timeZone);
    const represented = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      Number(parts.second),
    );
    guess += target - represented;
  }
  return new Date(guess);
}

function dateOnly(year, month, day) {
  return `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function reportingWeekBounds(instant, config) {
  if (!(instant instanceof Date) || Number.isNaN(instant.getTime())) {
    throw new TypeError('A valid device timestamp is required');
  }
  const { startDay, startHour, timeZone } = config;
  const parts = zonedParts(instant, timeZone);
  const year = Number(parts.year);
  const month = Number(parts.month);
  const day = Number(parts.day);
  const weekday = new Date(Date.UTC(year, month - 1, day)).getUTCDay() || 7;
  let daysSinceStart = (weekday - startDay + 7) % 7;
  if (daysSinceStart === 0 && Number(parts.hour) < startHour) daysSinceStart = 7;
  const localStart = new Date(Date.UTC(year, month - 1, day - daysSinceStart));
  const startYear = localStart.getUTCFullYear();
  const startMonth = localStart.getUTCMonth() + 1;
  const startDate = localStart.getUTCDate();
  const localEnd = new Date(Date.UTC(startYear, startMonth - 1, startDate + 7));
  const endYear = localEnd.getUTCFullYear();
  const endMonth = localEnd.getUTCMonth() + 1;
  const endDate = localEnd.getUTCDate();
  const lastDate = new Date(Date.UTC(endYear, endMonth - 1, endDate - 1));

  return {
    start: zonedLocalToUtc(startYear, startMonth, startDate, startHour, 0, 0, timeZone),
    end: zonedLocalToUtc(endYear, endMonth, endDate, startHour, 0, 0, timeZone),
    startDate: dateOnly(startYear, startMonth, startDate),
    endDate: dateOnly(
      lastDate.getUTCFullYear(),
      lastDate.getUTCMonth() + 1,
      lastDate.getUTCDate(),
    ),
  };
}

function parseDeviceTimestamp(value, timeZone) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  const withOffset = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/i;
  if (withOffset.test(text)) {
    const components = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
    const calendarDate = new Date(Date.UTC(
      Number(components[1]),
      Number(components[2]) - 1,
      Number(components[3]),
      Number(components[4]),
      Number(components[5]),
      Number(components[6]),
    ));
    if (
      calendarDate.getUTCFullYear() !== Number(components[1])
      || calendarDate.getUTCMonth() + 1 !== Number(components[2])
      || calendarDate.getUTCDate() !== Number(components[3])
      || calendarDate.getUTCHours() !== Number(components[4])
      || calendarDate.getUTCMinutes() !== Number(components[5])
      || calendarDate.getUTCSeconds() !== Number(components[6])
    ) return null;
    const date = new Date(text);
    return Number.isNaN(date.getTime()) ? null : date;
  }
  const local = text.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?$/);
  if (!local) return null;
  const [, year, month, day, hour, minute, second = '0', fraction = '0'] = local;
  const calendarDate = new Date(Date.UTC(
    Number(year),
    Number(month) - 1,
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
  ));
  if (
    calendarDate.getUTCFullYear() !== Number(year)
    || calendarDate.getUTCMonth() + 1 !== Number(month)
    || calendarDate.getUTCDate() !== Number(day)
    || calendarDate.getUTCHours() !== Number(hour)
    || calendarDate.getUTCMinutes() !== Number(minute)
    || calendarDate.getUTCSeconds() !== Number(second)
  ) return null;
  const date = zonedLocalToUtc(
    Number(year),
    Number(month),
    Number(day),
    Number(hour),
    Number(minute),
    Number(second),
    timeZone,
  );
  const millis = Number(fraction.padEnd(3, '0'));
  date.setUTCMilliseconds(millis);
  return Number.isNaN(date.getTime()) ? null : date;
}

function classifyGps({ distanceMeters, accuracyMeters, limitMeters, hasFix, hasMappedLocation }) {
  if (!hasFix || !hasMappedLocation) return 'not_available';
  if (
    !Number.isFinite(distanceMeters)
    || !Number.isFinite(accuracyMeters)
    || !Number.isFinite(limitMeters)
  ) {
    return 'uncertain';
  }
  if (distanceMeters + accuracyMeters <= limitMeters) return 'ok';
  if (distanceMeters - accuracyMeters > limitMeters) return 'mismatch';
  return 'uncertain';
}

module.exports = {
  classifyGps,
  contentHash,
  parseDeviceTimestamp,
  reportingWeekBounds,
  stableStringify,
};
