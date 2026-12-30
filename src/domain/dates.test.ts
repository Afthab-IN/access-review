import { describe, expect, it } from 'vitest';
import { addBusinessDays, addDays, daysBetween, longDate, longStamp } from './dates';

describe('dates', () => {
  it('counts whole days across month and year ends', () => {
    expect(daysBetween('2026-12-15', '2026-12-22')).toBe(7);
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-12-22', '2026-12-15')).toBe(-7);
    expect(daysBetween('2026-12-15T23:59', '2026-12-16')).toBe(1);
  });
  it('adds calendar days', () => {
    expect(addDays('2026-02-27', 2)).toBe('2026-03-01');
    expect(addDays('2026-12-01', -1)).toBe('2026-11-30');
  });
  it('adds business days, skipping weekends', () => {
    expect(addBusinessDays('2026-12-11', 1)).toBe('2026-12-14'); // Fri to Mon
    expect(addBusinessDays('2026-12-14', 5)).toBe('2026-12-21');
    expect(addBusinessDays('2026-12-12', 1)).toBe('2026-12-14'); // Sat to Mon
  });
  it('formats for people', () => {
    expect(longDate('2026-12-15')).toBe('15 Dec 2026');
    expect(longDate(null)).toBe('Never');
    expect(longStamp('2026-12-15T09:05')).toBe('15 Dec 2026, 09:05');
  });
});
