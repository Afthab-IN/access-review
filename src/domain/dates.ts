import type { ISODate } from './types';

const DAY = 86_400_000;

function parse(d: ISODate): number {
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, day ?? 1);
}

function format(ms: number): ISODate {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Whole days from a to b (positive when b is later). Works on dates or timestamps. */
export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((parse(b) - parse(a)) / DAY);
}

export function addDays(d: ISODate, n: number): ISODate {
  return format(parse(d) + n * DAY);
}

export function isWeekend(d: ISODate): boolean {
  const wd = new Date(parse(d)).getUTCDay();
  return wd === 0 || wd === 6;
}

/** Adds n business days (Mon to Fri). A start on a weekend counts from the next Monday. */
export function addBusinessDays(d: ISODate, n: number): ISODate {
  let cur = d.slice(0, 10);
  let left = n;
  while (left > 0) {
    cur = addDays(cur, 1);
    if (!isWeekend(cur)) left -= 1;
  }
  return cur;
}

export function dateOf(stamp: string): ISODate {
  return stamp.slice(0, 10);
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 15 Dec 2026 */
export function longDate(d: ISODate | null | undefined): string {
  if (!d) return 'Never';
  const [y, m, day] = d.slice(0, 10).split('-').map(Number);
  return `${day} ${MONTHS[(m ?? 1) - 1]} ${y}`;
}

/** 15 Dec 2026, 14:05 */
export function longStamp(s: string | null | undefined): string {
  if (!s) return '';
  const time = s.length > 10 ? `, ${s.slice(11, 16)}` : '';
  return `${longDate(s)}${time}`;
}
