import type { EventItem } from '@/types/events';

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;

export interface CalendarDateParts {
  year: number;
  month: number;
  day: number;
}

/**
 * Validates that year, month (1-12), and day (1-31) represent a real calendar date without rollover.
 */
export function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day) ||
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31
  ) {
    return false;
  }

  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
}

/**
 * Parses a YYYY-MM-DD calendar date string without timezone-induced date shifts.
 */
export function parseCalendarDate(value: string): CalendarDateParts | null {
  const trimmed = value.trim();
  const match = CALENDAR_DATE_REGEX.exec(trimmed);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  return { year, month, day };
}

function createLocalMidnightDate(
  year: number,
  monthIndex: number,
  day: number,
): Date {
  const date = new Date(0);
  date.setFullYear(year, monthIndex, day);
  date.setHours(0, 0, 0, 0);
  return date;
}

/**
 * Converts a YYYY-MM-DD local calendar date into an ISO 8601 UTC string for local 00:00:00.000.
 */
export function toLocalStartOfDayIso(dateString: string): string | null {
  const parts = parseCalendarDate(dateString);
  if (!parts) {
    return null;
  }

  return createLocalMidnightDate(
    parts.year,
    parts.month - 1,
    parts.day,
  ).toISOString();
}

/**
 * Converts a YYYY-MM-DD local calendar date into an ISO 8601 UTC string for the next local day's midnight (exclusive endBefore).
 * Uses local calendar arithmetic so month/year rollovers, leap years, and DST transitions resolve accurately.
 */
export function toLocalNextDayStartIso(dateString: string): string | null {
  const parts = parseCalendarDate(dateString);
  if (!parts) {
    return null;
  }

  return createLocalMidnightDate(
    parts.year,
    parts.month - 1,
    parts.day + 1,
  ).toISOString();
}

/**
 * Formats an ISO timestamp into a concise local calendar date string (e.g., "20 Dec 2026").
 */
export function formatEventDate(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }

  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

/**
 * Formats an ISO timestamp into a concise local time string (e.g., "6:00 pm").
 */
export function formatEventTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return '';
  }

  return new Intl.DateTimeFormat('en-IN', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(parsed);
}

/**
 * Formats an ISO timestamp into a local date and time string.
 */
export function formatEventDateTime(isoTimestamp: string): string {
  const datePart = formatEventDate(isoTimestamp);
  const timePart = formatEventTime(isoTimestamp);
  return timePart ? `${datePart} · ${timePart}` : datePart;
}

/**
 * Returns true if the event start time is less than or equal to the reference instant.
 */
export function hasEventStarted(
  startsAtIso: string,
  nowMs: number = Date.now(),
): boolean {
  const startsAtMs = Date.parse(startsAtIso);
  if (!Number.isFinite(startsAtMs)) {
    return true;
  }
  return startsAtMs <= nowMs;
}

/**
 * Evaluates whether an event is currently eligible for ticket booking based on the latest known snapshot.
 */
export function isEventBookable(
  event: EventItem,
  nowMs: number = Date.now(),
): boolean {
  return (
    event.deletedAt === null &&
    event.seatsAvailable > 0 &&
    !hasEventStarted(event.startsAt, nowMs)
  );
}
