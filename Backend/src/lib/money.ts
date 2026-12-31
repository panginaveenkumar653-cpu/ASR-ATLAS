export function isValidDecimalString(value: string): boolean {
  return /^(?:0|[1-9]\d*)(?:\.\d{1,2})?$/.test(value);
}

export function decimalToMinorUnits(value: string): bigint {
  if (!isValidDecimalString(value)) {
    throw new Error('Invalid decimal string');
  }
  const parts = value.split('.');
  const whole = parts[0] || '0';
  const fraction = parts[1] || '';
  return BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
}

export function minorUnitsToDecimal(value: bigint): string {
  const negative = value < 0n;
  const absolute = negative ? -value : value;
  const result = `${absolute / 100n}.${(absolute % 100n).toString().padStart(2, '0')}`;
  return negative ? `-${result}` : result;
}
