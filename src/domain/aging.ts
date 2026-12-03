/**
 * Aging rule for the Aging Stock view.
 *
 * Requirement: a vehicle is "aging stock" when it has been in inventory for
 * more than 90 days. We count completed calendar days in the dealer group's
 * local time zone:
 *
 *   daysInStock = businessDate - stockEntryDate   (both group-local dates)
 *   aging       = daysInStock > 90                 (i.e. day 91 onwards)
 *
 * Counting calendar dates (not elapsed hours) means a vehicle's age changes
 * once per local midnight and never depends on the time of day it arrived.
 */

export const AGING_THRESHOLD_DAYS = 90;

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

/** Parses a strict YYYY-MM-DD date into a UTC day number, or null if invalid. */
export function toDayNumber(isoDate: string): number | null {
  const match = ISO_DATE.exec(isoDate);
  if (!match) return null;
  const [, y, m, d] = match;
  const year = Number(y);
  const month = Number(m);
  const day = Number(d);
  const utc = Date.UTC(year, month - 1, day);
  const check = new Date(utc);
  // Reject dates that roll over, such as 2026-02-30.
  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() !== month - 1 ||
    check.getUTCDate() !== day
  ) {
    return null;
  }
  return utc / MS_PER_DAY;
}

/** Returns the calendar date (YYYY-MM-DD) of an instant in the given IANA time zone. */
export function businessDateFor(instant: Date, timeZone: string): string {
  // en-CA formats as YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

/** Adds a number of days to a YYYY-MM-DD date. */
export function addDays(isoDate: string, days: number): string {
  const n = toDayNumber(isoDate);
  if (n === null) throw new Error(`Invalid ISO date: ${isoDate}`);
  return new Date((n + days) * MS_PER_DAY).toISOString().slice(0, 10);
}

/**
 * Completed calendar days in stock, or null when the age is unknown.
 * Unknown covers a missing or malformed entry date and an entry date in the
 * future, which indicates bad source data rather than a negative age.
 */
export function daysInStock(stockEntryDate: string | null, businessDate: string): number | null {
  if (stockEntryDate === null) return null;
  const entry = toDayNumber(stockEntryDate);
  const today = toDayNumber(businessDate);
  if (entry === null || today === null) return null;
  const days = today - entry;
  return days < 0 ? null : days;
}

export function isAging(days: number | null): boolean {
  return days !== null && days > AGING_THRESHOLD_DAYS;
}

/**
 * Urgency tiers within aging stock, so the oldest vehicles stand out.
 *   aging     91 to 120 days
 *   overaged  121 to 180 days
 *   critical  181 days or more
 */
export type AgingSeverity = 'aging' | 'overaged' | 'critical';

export const OVERAGED_FROM_DAYS = 121;
export const CRITICAL_FROM_DAYS = 181;

export const SEVERITY_LABELS: Readonly<Record<AgingSeverity, string>> = {
  aging: 'Aging',
  overaged: 'Overaged',
  critical: 'Critical',
};

/** Severity for an aging vehicle, or null when it is not aging (including unknown age). */
export function agingSeverity(days: number | null): AgingSeverity | null {
  if (!isAging(days) || days === null) return null;
  if (days >= CRITICAL_FROM_DAYS) return 'critical';
  if (days >= OVERAGED_FROM_DAYS) return 'overaged';
  return 'aging';
}

export type AgeBand = 'any' | '0-30' | '31-60' | '61-90' | '91-120' | '121-180' | '181+' | 'unknown';

export const AGE_BANDS: ReadonlyArray<{ value: AgeBand; label: string }> = [
  { value: 'any', label: 'Any age' },
  { value: '0-30', label: '0 to 30 days' },
  { value: '31-60', label: '31 to 60 days' },
  { value: '61-90', label: '61 to 90 days' },
  { value: '91-120', label: '91 to 120 days (aging)' },
  { value: '121-180', label: '121 to 180 days (overaged)' },
  { value: '181+', label: '181 days or more (critical)' },
  { value: 'unknown', label: 'Age unknown' },
];

export function matchesAgeBand(days: number | null, band: AgeBand): boolean {
  if (band === 'any') return true;
  if (band === 'unknown') return days === null;
  if (days === null) return false;
  switch (band) {
    case '0-30':
      return days <= 30;
    case '31-60':
      return days >= 31 && days <= 60;
    case '61-90':
      return days >= 61 && days <= 90;
    case '91-120':
      return days >= 91 && days <= 120;
    case '121-180':
      return days >= 121 && days <= 180;
    case '181+':
      return days >= 181;
  }
}
