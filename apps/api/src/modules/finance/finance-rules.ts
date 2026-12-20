// Pure domain rules. No persistence, parser, provider or route dependencies.
const MAX = BigInt(Number.MAX_SAFE_INTEGER);
function bounded(n: bigint): bigint {
  if (n < -MAX || n > MAX) throw new Error('range');
  return n;
}
export function readMinor(value: unknown): bigint {
  if (typeof value !== 'string' || value.length > 17 || !/^(0|-?[1-9][0-9]*)$/.test(value)) throw new Error('amount');
  return bounded(BigInt(value));
}
export function writeMinor(value: bigint): string { return bounded(value).toString(); }
export function decimalToMinor(value: unknown, exponent: number): string {
  if (!Number.isInteger(exponent) || exponent < 0 || exponent > 9) throw new Error('exponent');
  if (typeof value !== 'string' || value.length > 27 || !/^-?(0|[1-9][0-9]*)(\.[0-9]+)?$/.test(value)) throw new Error('amount');
  const [whole, fraction = ''] = value.replace(/^-/, '').split('.');
  if (fraction.length > exponent) throw new Error('precision');
  const n = BigInt(whole!) * 10n ** BigInt(exponent) + BigInt(fraction.padEnd(exponent, '0') || '0');
  return writeMinor(value.startsWith('-') ? -n : n);
}
