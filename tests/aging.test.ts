import { describe, expect, it } from 'vitest';
import { addDays, agingSeverity, businessDateFor, daysInStock, isAging, matchesAgeBand, toDayNumber } from '../src/domain/aging';

describe('daysInStock', () => {
  it('counts completed calendar days between entry date and business date', () => {
    expect(daysInStock('2026-12-03', '2026-12-03')).toBe(0);
    expect(daysInStock('2026-12-02', '2026-12-03')).toBe(1);
    expect(daysInStock('2026-09-04', '2026-12-03')).toBe(90);
  });

  it('handles month, year and leap-day boundaries', () => {
    expect(daysInStock('2025-12-31', '2026-01-01')).toBe(1);
    expect(daysInStock('2028-02-28', '2028-03-01')).toBe(2); // 2028 is a leap year
    expect(daysInStock('2027-02-28', '2027-03-01')).toBe(1);
  });

  it('returns null (age unknown) for missing, malformed, impossible or future dates', () => {
    expect(daysInStock(null, '2026-12-03')).toBeNull();
    expect(daysInStock('03/12/2026', '2026-12-03')).toBeNull();
    expect(daysInStock('2026-13-40', '2026-12-03')).toBeNull();
    expect(daysInStock('2026-02-30', '2026-12-03')).toBeNull();
    expect(daysInStock('2026-12-04', '2026-12-03')).toBeNull();
  });
});

describe('isAging (> 90 days)', () => {
  it('treats day 90 as not aging and day 91 as aging', () => {
    expect(isAging(90)).toBe(false);
    expect(isAging(91)).toBe(true);
  });

  it('never flags an unknown age', () => {
    expect(isAging(null)).toBe(false);
  });

  it('a vehicle crosses into aging exactly when the business date moves from day 90 to day 91', () => {
    const entry = addDays('2026-12-03', -90);
    expect(isAging(daysInStock(entry, '2026-12-03'))).toBe(false);
    expect(isAging(daysInStock(entry, '2026-12-04'))).toBe(true);
  });
});

describe('businessDateFor', () => {
  it('uses the dealer group time zone, not UTC', () => {
    // 23:30 UTC on 31 Mar 2026 is already 1 Apr in London (BST, UTC+1).
    const instant = new Date('2026-03-31T23:30:00Z');
    expect(businessDateFor(instant, 'Europe/London')).toBe('2026-04-01');
    expect(businessDateFor(instant, 'UTC')).toBe('2026-03-31');
  });

  it('age changes at local midnight, not at UTC midnight', () => {
    const entry = '2026-06-30';
    const beforeLocalMidnight = new Date('2026-09-28T22:59:00Z'); // 23:59 BST, 28 Sep
    const afterLocalMidnight = new Date('2026-09-28T23:01:00Z'); // 00:01 BST, 29 Sep
    expect(daysInStock(entry, businessDateFor(beforeLocalMidnight, 'Europe/London'))).toBe(90);
    expect(daysInStock(entry, businessDateFor(afterLocalMidnight, 'Europe/London'))).toBe(91);
  });
});

describe('agingSeverity', () => {
  it('is null below the aging threshold and for unknown age', () => {
    expect(agingSeverity(90)).toBeNull();
    expect(agingSeverity(null)).toBeNull();
  });

  it('tiers aging stock at 91, 121 and 181 days', () => {
    expect(agingSeverity(91)).toBe('aging');
    expect(agingSeverity(120)).toBe('aging');
    expect(agingSeverity(121)).toBe('overaged');
    expect(agingSeverity(180)).toBe('overaged');
    expect(agingSeverity(181)).toBe('critical');
    expect(agingSeverity(400)).toBe('critical');
  });
});

describe('matchesAgeBand', () => {
  it('places boundary days in the right band', () => {
    expect(matchesAgeBand(90, '61-90')).toBe(true);
    expect(matchesAgeBand(91, '61-90')).toBe(false);
    expect(matchesAgeBand(91, '91-120')).toBe(true);
    expect(matchesAgeBand(120, '121-180')).toBe(false);
    expect(matchesAgeBand(121, '121-180')).toBe(true);
    expect(matchesAgeBand(180, '121-180')).toBe(true);
    expect(matchesAgeBand(181, '181+')).toBe(true);
    expect(matchesAgeBand(180, '181+')).toBe(false);
  });

  it('only the unknown band matches an unknown age', () => {
    expect(matchesAgeBand(null, 'unknown')).toBe(true);
    expect(matchesAgeBand(null, '0-30')).toBe(false);
    expect(matchesAgeBand(null, 'any')).toBe(true);
  });
});

describe('toDayNumber', () => {
  it('rejects non-ISO strings', () => {
    expect(toDayNumber('2026-1-1')).toBeNull();
    expect(toDayNumber('')).toBeNull();
  });
});
