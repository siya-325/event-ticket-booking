const DECIMAL_STRING_REGEX = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Maximum total booking amount supported by backend Decimal(18, 2): 9,999,999,999,999,999.99 (in minor units).
 */
export const MAX_BOOKING_TOTAL_MINOR_UNITS = 999_999_999_999_999_999n;

/**
 * Maximum single-ticket price supported by backend Decimal(10, 2): 99,999,999.99 (in minor units).
 */
export const MAX_TICKET_PRICE_MINOR_UNITS = 9_999_999_999n;

const integerFormatter = new Intl.NumberFormat('en-IN');

/**
 * Parses a non-negative decimal string with up to two fractional digits into exact minor units (paise) using BigInt.
 */
export function parseDecimalToMinorUnits(value: string): bigint | null {
  const trimmed = value.trim();
  const match = DECIMAL_STRING_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const wholePart = BigInt(match[1]);
  const fractionalDigits = (match[2] ?? '').padEnd(2, '0');
  const fractionalPart = BigInt(fractionalDigits);

  return wholePart * 100n + fractionalPart;
}

/**
 * Computes exact total minor units for `unitPrice * tickets` without floating-point arithmetic.
 */
export function calculateBookingTotalMinorUnits(
  unitPrice: string,
  tickets: number,
): bigint | null {
  if (!Number.isInteger(tickets) || tickets < 0) {
    return null;
  }

  const unitMinorUnits = parseDecimalToMinorUnits(unitPrice);
  if (unitMinorUnits === null) {
    return null;
  }

  return unitMinorUnits * BigInt(tickets);
}

export function exceedsMaxBookingTotal(totalMinorUnits: bigint): boolean {
  return totalMinorUnits > MAX_BOOKING_TOTAL_MINOR_UNITS;
}

export function isFreePrice(decimalString: string): boolean {
  const minorUnits = parseDecimalToMinorUnits(decimalString);
  return minorUnits === 0n;
}

/**
 * Formats an exact minor-unit BigInt into a plain two-decimal string (e.g., 199900n -> "1999.00").
 */
export function formatMinorUnitsToDecimalString(minorUnits: bigint): string {
  const isNegative = minorUnits < 0n;
  const absValue = isNegative ? -minorUnits : minorUnits;
  const whole = absValue / 100n;
  const fraction = (absValue % 100n).toString().padStart(2, '0');
  return `${isNegative ? '-' : ''}${whole.toString()}.${fraction}`;
}

/**
 * Formats an exact minor-unit BigInt in INR with grouping separators and two decimal places.
 */
export function formatInrFromMinorUnits(minorUnits: bigint): string {
  const isNegative = minorUnits < 0n;
  const absValue = isNegative ? -minorUnits : minorUnits;
  const whole = absValue / 100n;
  const fraction = (absValue % 100n).toString().padStart(2, '0');
  const formattedWhole = integerFormatter.format(whole);
  return `${isNegative ? '-' : ''}₹${formattedWhole}.${fraction}`;
}

/**
 * Formats a decimal price string (such as "999.50") in INR without floating-point precision loss.
 */
export function formatInr(decimalString: string): string {
  const minorUnits = parseDecimalToMinorUnits(decimalString);
  if (minorUnits === null) {
    return decimalString;
  }
  return formatInrFromMinorUnits(minorUnits);
}
