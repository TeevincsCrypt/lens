/**
 * UTC date labels, formatted by hand so the server and the browser render identical text
 * (no locale or time-zone differences, no hydration mismatches).
 */
export const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export const dayParts = (isoDay: string) => {
  const [y, m, d] = isoDay.split('-').map(Number);
  return { y: y!, m: m! - 1, d: d! };
};
/** "7 Dec" from "2026-12-07". */
export const dayShort = (x: string) => {
  const p = dayParts(x);
  return `${p.d} ${MONTHS[p.m]}`;
};
/** "7 Dec 2026" from "2026-12-07". */
export const dayLong = (x: string) => {
  const p = dayParts(x);
  return `${p.d} ${MONTHS[p.m]} ${p.y}`;
};
/** "7 Dec 2026" from epoch milliseconds (UTC). */
export const dateOf = (ms: number) => dayLong(new Date(ms).toISOString().slice(0, 10));
/** "7 Dec 2026, 14:05 UTC" from epoch milliseconds. */
export const dateTimeOf = (ms: number) => `${dateOf(ms)}, ${new Date(ms).toISOString().slice(11, 16)} UTC`;

export type Bucket = 'day' | 'week' | 'month';
/** Axis label for a bucket start: "7 Dec", or "Dec ’26" for months. */
export const bucketShort = (bucket: Bucket) => (x: string) =>
  bucket === 'month' ? `${MONTHS[dayParts(x).m]} ’${String(dayParts(x).y).slice(2)}` : dayShort(x);
/** Tooltip label for a bucket start: "7 Dec 2026", "Week of 7 Dec 2026" or "Dec 2026". */
export const bucketLong = (bucket: Bucket) => (x: string) =>
  bucket === 'month' ? `${MONTHS[dayParts(x).m]} ${dayParts(x).y}` : bucket === 'week' ? `Week of ${dayLong(x)}` : dayLong(x);
export const bucketHead = (bucket: Bucket) => (bucket === 'day' ? 'Day (UTC)' : bucket === 'week' ? 'Week (UTC)' : 'Month (UTC)');

/** Compact USD for chart axes: $0.50, $12, $1.5k. */
export const axisUsd = (v: number) =>
  v >= 1000 ? `$${(v / 1000).toLocaleString('en-US', { maximumFractionDigits: 1 })}k` : Number.isInteger(v) ? `$${v}` : `$${v.toFixed(2)}`;
