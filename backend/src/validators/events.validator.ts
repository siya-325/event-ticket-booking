import { Prisma } from '@prisma/client';
import { z } from 'zod';

export const MAX_PG_INT4 = 2_147_483_647;
const MAX_DECIMAL_10_2 = 99_999_999.99;

/**
 * Creates a strict Zod validator for positive PostgreSQL INT4 quantities.
 */
export function createPositivePgIntSchema(fieldLabel: string) {
  return z
    .number({
      required_error: `${fieldLabel} is required.`,
      invalid_type_error: `${fieldLabel} must be a whole JSON number.`,
    })
    .finite(`${fieldLabel} must be a finite JSON number.`)
    .int(`${fieldLabel} must be a whole number.`)
    .min(1, `${fieldLabel} must be at least 1.`)
    .max(
      MAX_PG_INT4,
      `${fieldLabel} exceeds the supported integer column limit.`,
    );
}

const ISO_8601_WITH_TZ_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})[Tt](\d{2}):(\d{2}):(\d{2})(?:\.\d{1,9})?(?:([Zz])|([+-])(\d{2}):(\d{2}))$/;

/**
 * Validates that year/month/day represent a genuine calendar date without rollover.
 */
export function isValidCalendarDate(
  year: number,
  month: number,
  day: number,
): boolean {
  if (month < 1 || month > 12 || day < 1 || day > 31) {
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
 * Parses a strict ISO 8601 datetime string requiring an explicit timezone indicator (`Z` or `±HH:MM`).
 */
export function parseStrictIsoDateTimeWithTimezone(value: string): Date | null {
  const match = ISO_8601_WITH_TZ_REGEX.exec(value);
  if (!match) {
    return null;
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6]);

  if (!isValidCalendarDate(year, month, day)) {
    return null;
  }

  if (hour > 23 || minute > 59 || second > 59) {
    return null;
  }

  const tzSign = match[8];
  if (tzSign) {
    const offsetHours = Number(match[9]);
    const offsetMinutes = Number(match[10]);
    if (offsetHours > 23 || offsetMinutes > 59) {
      return null;
    }
  }

  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return null;
  }

  return parsed;
}

const startsAtSchema = z
  .string({
    required_error: 'Start date and time is required.',
    invalid_type_error: 'Start date and time must be an ISO 8601 string.',
  })
  .superRefine((value, ctx) => {
    if (!parseStrictIsoDateTimeWithTimezone(value)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message:
          'Start date and time must be a valid ISO 8601 datetime with an explicit timezone offset or Z.',
      });
    }
  })
  .transform((value) => parseStrictIsoDateTimeWithTimezone(value) as Date);

const ticketPriceSchema = z
  .number({
    required_error: 'Ticket price is required.',
    invalid_type_error: 'Ticket price must be a finite JSON number.',
  })
  .refine((value) => Number.isFinite(value), {
    message: 'Ticket price must be a finite JSON number.',
  })
  .refine((value) => value >= 0, {
    message: 'Ticket price must be greater than or equal to 0.',
  })
  .refine((value) => value <= MAX_DECIMAL_10_2, {
    message: 'Ticket price exceeds the supported Decimal(10, 2) maximum.',
  })
  .refine((value) => /^\d+(?:\.\d{1,2})?$/.test(value.toString()), {
    message: 'Ticket price must have at most two decimal places.',
  })
  .transform((value) => new Prisma.Decimal(value.toString()));

const seatsAvailableSchema = z
  .number({
    required_error: 'Seats available is required.',
    invalid_type_error: 'Seats available must be a whole JSON number.',
  })
  .int('Seats available must be a whole number.')
  .min(0, 'Seats available must be greater than or equal to 0.')
  .max(
    MAX_PG_INT4,
    'Seats available exceeds the supported integer column limit.',
  );

const editableEventFields = {
  eventCode: z
    .string({
      required_error: 'Event code is required.',
      invalid_type_error: 'Event code must be a string.',
    })
    .trim()
    .min(3, 'Event code must be between 3 and 30 characters.')
    .max(30, 'Event code must be between 3 and 30 characters.')
    .transform((value) => value.toUpperCase()),
  name: z
    .string({
      required_error: 'Event name is required.',
      invalid_type_error: 'Event name must be a string.',
    })
    .trim()
    .min(2, 'Event name must be between 2 and 150 characters.')
    .max(150, 'Event name must be between 2 and 150 characters.'),
  venue: z
    .string({
      required_error: 'Venue is required.',
      invalid_type_error: 'Venue must be a string.',
    })
    .trim()
    .min(2, 'Venue must be between 2 and 200 characters.')
    .max(200, 'Venue must be between 2 and 200 characters.'),
  category: z
    .string({
      required_error: 'Category is required.',
      invalid_type_error: 'Category must be a string.',
    })
    .trim()
    .min(2, 'Category must be between 2 and 50 characters.')
    .max(50, 'Category must be between 2 and 50 characters.'),
  startsAt: startsAtSchema,
  ticketPrice: ticketPriceSchema,
};

export const createEventSchema = z
  .object({
    ...editableEventFields,
    seatsAvailable: seatsAvailableSchema,
  })
  .strict();

export const updateEventSchema = z
  .object(editableEventFields)
  .partial()
  .strict()
  .refine((data) => Object.keys(data).length > 0, {
    message: 'At least one editable event field must be provided.',
  });

export const eventIdParamsSchema = z
  .object({
    id: z.string().uuid('Event ID must be a valid UUID.'),
  })
  .strict();

export const addSeatsSchema = z
  .object({
    seats: createPositivePgIntSchema('Seats'),
  })
  .strict();

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type EventIdParams = z.infer<typeof eventIdParamsSchema>;
export type AddSeatsInput = z.infer<typeof addSeatsSchema>;

const CALENDAR_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/;
const DECIMAL_QUERY_REGEX = /^\d{1,8}(?:\.\d{1,2})?$/;

export interface ParsedDateBoundary {
  date: Date;
  isExclusive: boolean;
}

function parseCalendarDateUtc(value: string): {
  year: number;
  month: number;
  day: number;
} | null {
  const match = CALENDAR_DATE_REGEX.exec(value);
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

function parseDateBoundaryValue(
  value: string,
  kind: 'start' | 'end' | 'endBefore',
): ParsedDateBoundary | null {
  if (kind !== 'endBefore') {
    const calendar = parseCalendarDateUtc(value);
    if (calendar) {
      if (kind === 'start') {
        return {
          date: new Date(
            Date.UTC(
              calendar.year,
              calendar.month - 1,
              calendar.day,
              0,
              0,
              0,
              0,
            ),
          ),
          isExclusive: false,
        };
      }

      return {
        date: new Date(
          Date.UTC(
            calendar.year,
            calendar.month - 1,
            calendar.day + 1,
            0,
            0,
            0,
            0,
          ),
        ),
        isExclusive: true,
      };
    }
  }

  const timestamp = parseStrictIsoDateTimeWithTimezone(value);
  if (!timestamp) {
    return null;
  }

  return {
    date: timestamp,
    isExclusive: kind === 'endBefore',
  };
}

function createDateBoundarySchema(kind: 'start' | 'end' | 'endBefore') {
  const formatHint =
    kind === 'endBefore'
      ? 'valid ISO 8601 datetime with an explicit timezone offset or Z'
      : 'valid YYYY-MM-DD calendar date or ISO 8601 datetime with an explicit timezone offset or Z';

  return z
    .string({
      invalid_type_error: `${kind} parameter must be a single string.`,
    })
    .superRefine((value, ctx) => {
      if (!parseDateBoundaryValue(value, kind)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Invalid date format. Expected a ${formatHint}.`,
        });
      }
    })
    .transform(
      (value) => parseDateBoundaryValue(value, kind) as ParsedDateBoundary,
    );
}

const booleanQuerySchema = z
  .string({
    invalid_type_error: 'Boolean query parameter must be a single string.',
  })
  .refine((value) => value === 'true' || value === 'false', {
    message: 'Boolean query parameter must be "true" or "false".',
  })
  .optional()
  .default('false')
  .transform((value) => value === 'true');

const decimalQuerySchema = z
  .string({
    invalid_type_error: 'Price filter must be a single numeric string.',
  })
  .refine((value) => DECIMAL_QUERY_REGEX.test(value), {
    message:
      'Price filter must be a non-negative decimal number with at most two decimal places within Decimal(10, 2).',
  })
  .transform((value) => new Prisma.Decimal(value));

export const listEventsQuerySchema = z
  .object({
    includePast: booleanQuerySchema,
  })
  .strict();

export const searchEventsQuerySchema = z
  .object({
    name: z
      .string({ invalid_type_error: 'Name filter must be a single string.' })
      .trim()
      .min(1, 'Name filter cannot be empty.')
      .max(150, 'Name filter must not exceed 150 characters.')
      .optional(),
    venue: z
      .string({ invalid_type_error: 'Venue filter must be a single string.' })
      .trim()
      .min(1, 'Venue filter cannot be empty.')
      .max(200, 'Venue filter must not exceed 200 characters.')
      .optional(),
    category: z
      .string({
        invalid_type_error: 'Category filter must be a single string.',
      })
      .trim()
      .min(1, 'Category filter cannot be empty.')
      .max(50, 'Category filter must not exceed 50 characters.')
      .optional(),
    startDate: createDateBoundarySchema('start').optional(),
    endDate: createDateBoundarySchema('end').optional(),
    endBefore: createDateBoundarySchema('endBefore').optional(),
    minPrice: decimalQuerySchema.optional(),
    maxPrice: decimalQuerySchema.optional(),
    includePast: booleanQuerySchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.endDate && data.endBefore) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endBefore'],
        message: 'endDate and endBefore cannot be supplied together.',
      });
    }

    if (data.minPrice && data.maxPrice && data.minPrice.gt(data.maxPrice)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['minPrice'],
        message: 'minPrice cannot be greater than maxPrice.',
      });
    }

    const upperBoundary = data.endDate ?? data.endBefore;
    if (data.startDate && upperBoundary) {
      const startMs = data.startDate.date.getTime();
      const upperMs = upperBoundary.date.getTime();
      const isValidRange = upperBoundary.isExclusive
        ? startMs < upperMs
        : startMs <= upperMs;

      if (!isValidRange) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['startDate'],
          message: 'startDate cannot be after the ending date boundary.',
        });
      }
    }
  });

export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type SearchEventsQuery = z.infer<typeof searchEventsQuerySchema>;
