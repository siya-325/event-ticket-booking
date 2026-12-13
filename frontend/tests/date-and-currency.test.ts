import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  calculateBookingTotalMinorUnits,
  exceedsMaxBookingTotal,
  formatInr,
  formatInrFromMinorUnits,
  formatMinorUnitsToDecimalString,
  isFreePrice,
  parseDecimalToMinorUnits,
} from '@/lib/currency';
import {
  hasEventStarted,
  isValidCalendarDate,
  parseCalendarDate,
  toLocalNextDayStartIso,
  toLocalStartOfDayIso,
} from '@/lib/date';

describe('Deterministic Asia/Kolkata Timezone & Calendar Utilities', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['Date'],
      now: new Date('2026-12-15T10:00:00.000Z'),
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('runs the primary test suite explicitly in Asia/Kolkata regardless of host timezone', () => {
    expect(['Asia/Kolkata', 'Asia/Calcutta']).toContain(
      Intl.DateTimeFormat().resolvedOptions().timeZone,
    );
    expect(new Date('2026-12-31T18:30:00.000Z').getTimezoneOffset()).toBe(-330);
  });

  it('converts local IST calendar boundaries to exact UTC ISO timestamps including 31 Dec -> 1 Jan endBefore', () => {
    // 20 Dec 2026 00:00:00 IST === 19 Dec 2026 18:30:00.000Z
    expect(toLocalStartOfDayIso('2026-12-20')).toBe('2026-12-19T18:30:00.000Z');

    // Until 31 Dec 2026 => exclusive 1 Jan 2027 00:00:00 IST === 2026-12-31T18:30:00.000Z
    const endBeforeIso = toLocalNextDayStartIso('2026-12-31');
    expect(endBeforeIso).toBe('2026-12-31T18:30:00.000Z');

    const endBeforeMs = Date.parse(endBeforeIso!);
    // Event on 31 Dec 2026 at 11:00 PM IST === 2026-12-31T17:30:00.000Z (must be included)
    const dec31At11PmIstMs = Date.parse('2026-12-31T17:30:00.000Z');
    // Event on 1 Jan 2027 at 12:00 AM IST === 2026-12-31T18:30:00.000Z (must be excluded)
    const jan1AtMidnightIstMs = Date.parse('2026-12-31T18:30:00.000Z');

    expect(dec31At11PmIstMs).toBeLessThan(endBeforeMs);
    expect(jan1AtMidnightIstMs).toBe(endBeforeMs);
  });

  it('supports same-day ranges, month rollover, and leap-year boundaries', () => {
    // Same-day range: 2027-02-20
    expect(toLocalStartOfDayIso('2027-02-20')).toBe('2027-02-19T18:30:00.000Z');
    expect(toLocalNextDayStartIso('2027-02-20')).toBe(
      '2027-02-20T18:30:00.000Z',
    );

    // Non-leap month rollover: 2027-02-28 -> 2027-03-01
    expect(toLocalNextDayStartIso('2027-02-28')).toBe(
      '2027-02-28T18:30:00.000Z',
    );

    // Leap year boundary: 2028-02-29 is valid and rolls over to 2028-03-01
    expect(parseCalendarDate('2028-02-29')).toEqual({
      year: 2028,
      month: 2,
      day: 29,
    });
    expect(toLocalStartOfDayIso('2028-02-29')).toBe('2028-02-28T18:30:00.000Z');
    expect(toLocalNextDayStartIso('2028-02-29')).toBe(
      '2028-02-29T18:30:00.000Z',
    );
  });

  it('rejects invalid calendar dates without rollover', () => {
    expect(isValidCalendarDate(2027, 2, 29)).toBe(false);
    expect(isValidCalendarDate(2027, 4, 31)).toBe(false);
    expect(parseCalendarDate('2027-02-29')).toBeNull();
    expect(parseCalendarDate('2027-02-30')).toBeNull();
    expect(parseCalendarDate('2027-04-31')).toBeNull();
    expect(parseCalendarDate('2027-13-01')).toBeNull();
    expect(parseCalendarDate('not-a-date')).toBeNull();
    expect(toLocalStartOfDayIso('2027-02-29')).toBeNull();
    expect(toLocalNextDayStartIso('2027-04-31')).toBeNull();
  });

  it('evaluates event start eligibility strictly against the controlled current instant', () => {
    expect(hasEventStarted('2026-12-15T09:59:59.999Z')).toBe(true);
    expect(hasEventStarted('2026-12-15T10:00:00.000Z')).toBe(true);
    expect(hasEventStarted('2026-12-15T10:00:00.001Z')).toBe(false);
  });
});

describe('Exact Minor-Unit Monetary Utilities', () => {
  it('computes exact BigInt totals without IEEE-754 floating-point drift', () => {
    expect(parseDecimalToMinorUnits('19.99')).toBe(1999n);
    expect(parseDecimalToMinorUnits('0.00')).toBe(0n);
    expect(isFreePrice('0.00')).toBe(true);
    expect(isFreePrice('0.01')).toBe(false);

    const total = calculateBookingTotalMinorUnits('19.99', 3);
    expect(total).toBe(5997n);
    expect(formatMinorUnitsToDecimalString(total!)).toBe('59.97');
    expect(formatInrFromMinorUnits(total!)).toBe('₹59.97');
  });

  it('preserves precision for large Decimal(18, 2) monetary values and enforces the backend ceiling', () => {
    const allowedTotal = calculateBookingTotalMinorUnits(
      '99999999.99',
      100_000_000,
    );
    expect(allowedTotal).toBe(999_999_999_900_000_000n);
    expect(exceedsMaxBookingTotal(allowedTotal!)).toBe(false);
    expect(formatMinorUnitsToDecimalString(allowedTotal!)).toBe(
      '9999999999000000.00',
    );
    expect(formatInr('99999999.99')).toBe('₹9,99,99,999.99');

    const overflowTotal = calculateBookingTotalMinorUnits(
      '99999999.99',
      100_000_001,
    );
    expect(overflowTotal).toBe(1_000_000_009_899_999_999n);
    expect(exceedsMaxBookingTotal(overflowTotal!)).toBe(true);
  });
});
