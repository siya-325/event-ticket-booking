import {
  MAX_TICKET_PRICE_MINOR_UNITS,
  parseDecimalToMinorUnits,
} from '@/lib/currency';
import {
  combineLocalDateTimeToIso,
  formatIsoToLocalDateInput,
  formatIsoToLocalTimeInput,
} from '@/lib/date';
import type {
  CreateEventInput,
  EventItem,
  UpdateEventInput,
} from '@/types/events';

export const MAX_PG_INT4 = 2_147_483_647;

export interface EventFormValues {
  eventCode: string;
  name: string;
  category: string;
  venue: string;
  eventDate: string;
  eventTime: string;
  ticketPrice: string;
  seatsAvailable: string;
}

export type EventFormField = keyof EventFormValues;
export type EventFormErrors = Partial<
  Record<EventFormField | 'dateTime', string>
>;

export function normalizeEventCode(value: string): string {
  return value.trim().toUpperCase();
}

const SEQUENTIAL_EVT_CODE_REGEX = /^EVT-(\d+)$/;

/**
 * Computes the next sequential EVT-XXX event code from existing events (e.g., EVT-008 -> EVT-009),
 * ensuring the suggestion does not match any active event code.
 */
export function suggestNextEventCode(events: EventItem[]): string {
  const existingCodes = new Set<string>();
  let maxNumber = 0;

  for (const item of events) {
    const normalized = normalizeEventCode(item.eventCode);
    if (!normalized) {
      continue;
    }
    existingCodes.add(normalized);

    const match = SEQUENTIAL_EVT_CODE_REGEX.exec(normalized);
    if (match) {
      const parsed = Number(match[1]);
      if (Number.isSafeInteger(parsed) && parsed > maxNumber) {
        maxNumber = parsed;
      }
    }
  }

  let candidateNum = maxNumber + 1;
  while (candidateNum < Number.MAX_SAFE_INTEGER) {
    const candidate = `EVT-${String(candidateNum).padStart(3, '0')}`;
    if (!existingCodes.has(candidate)) {
      return candidate;
    }
    candidateNum += 1;
  }

  return 'EVT-001';
}

export function getInitialEventFormValues(
  event?: EventItem | null,
  suggestedEventCode = '',
): EventFormValues {
  if (!event) {
    return {
      eventCode: suggestedEventCode,
      name: '',
      category: '',
      venue: '',
      eventDate: '',
      eventTime: '',
      ticketPrice: '',
      seatsAvailable: '',
    };
  }

  return {
    eventCode: event.eventCode,
    name: event.name,
    category: event.category,
    venue: event.venue,
    eventDate: formatIsoToLocalDateInput(event.startsAt),
    eventTime: formatIsoToLocalTimeInput(event.startsAt),
    ticketPrice: event.ticketPrice,
    seatsAvailable: String(event.seatsAvailable),
  };
}

function validateTicketPriceField(rawValue: string): {
  value: number | null;
  minorUnits: bigint | null;
  error?: string;
} {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price is required.',
    };
  }

  if (trimmed.startsWith('-')) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price cannot be negative.',
    };
  }

  if (!/^\d+(?:\.\d*)?$/.test(trimmed)) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price must be a valid non-negative number.',
    };
  }

  const [, fractionalPart = ''] = trimmed.split('.');
  if (fractionalPart.length > 2 || trimmed.endsWith('.')) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price must have at most two decimal places.',
    };
  }

  const minorUnits = parseDecimalToMinorUnits(trimmed);
  if (minorUnits === null) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price must be a valid non-negative number.',
    };
  }

  if (minorUnits > MAX_TICKET_PRICE_MINOR_UNITS) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price exceeds the supported Decimal(10, 2) maximum.',
    };
  }

  const numericValue = Number(trimmed);
  if (!Number.isFinite(numericValue)) {
    return {
      value: null,
      minorUnits: null,
      error: 'Ticket price must be a finite number.',
    };
  }

  return {
    value: numericValue,
    minorUnits,
  };
}

function validateSeatsAvailableField(rawValue: string): {
  value: number | null;
  error?: string;
} {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return {
      value: null,
      error: 'Initial available seats is required.',
    };
  }

  if (trimmed.startsWith('-')) {
    return {
      value: null,
      error: 'Available seats must be greater than or equal to 0.',
    };
  }

  if (/^\d+\.\d*$/.test(trimmed)) {
    return {
      value: null,
      error: 'Available seats must be a whole number.',
    };
  }

  if (!/^\d+$/.test(trimmed)) {
    return {
      value: null,
      error: 'Available seats must be a whole number.',
    };
  }

  const bigIntValue = BigInt(trimmed);
  if (bigIntValue > BigInt(MAX_PG_INT4)) {
    return {
      value: null,
      error: 'Available seats exceeds the supported integer column limit.',
    };
  }

  return {
    value: Number(bigIntValue),
  };
}

export interface EventFormValidationOutcome {
  errors: EventFormErrors;
  createPayload: CreateEventInput | null;
  updatePayload: UpdateEventInput | null;
  hasChanges: boolean;
}

/**
 * Validates create/edit event form values against verified backend contracts.
 * In edit mode, preserves unchanged historical timestamps and computes a changed-fields-only PUT payload.
 */
export function validateEventForm(
  values: EventFormValues,
  options: {
    mode: 'create' | 'edit';
    originalEvent?: EventItem | null;
    nowMs?: number;
  },
): EventFormValidationOutcome {
  const nowMs = options.nowMs ?? Date.now();
  const errors: EventFormErrors = {};

  const normalizedCode = normalizeEventCode(values.eventCode);
  if (!normalizedCode) {
    errors.eventCode = 'Event code is required.';
  } else if (normalizedCode.length < 3 || normalizedCode.length > 30) {
    errors.eventCode = 'Event code must be between 3 and 30 characters.';
  }

  const trimmedName = values.name.trim();
  if (!trimmedName) {
    errors.name = 'Event name is required.';
  } else if (trimmedName.length < 2 || trimmedName.length > 150) {
    errors.name = 'Event name must be between 2 and 150 characters.';
  }

  const trimmedCategory = values.category.trim();
  if (!trimmedCategory) {
    errors.category = 'Category is required.';
  } else if (trimmedCategory.length < 2 || trimmedCategory.length > 50) {
    errors.category = 'Category must be between 2 and 50 characters.';
  }

  const trimmedVenue = values.venue.trim();
  if (!trimmedVenue) {
    errors.venue = 'Venue is required.';
  } else if (trimmedVenue.length < 2 || trimmedVenue.length > 200) {
    errors.venue = 'Venue must be between 2 and 200 characters.';
  }

  const priceResult = validateTicketPriceField(values.ticketPrice);
  if (priceResult.error) {
    errors.ticketPrice = priceResult.error;
  }

  if (options.mode === 'create') {
    const seatsResult = validateSeatsAvailableField(values.seatsAvailable);
    if (seatsResult.error) {
      errors.seatsAvailable = seatsResult.error;
    }

    const trimmedDate = values.eventDate.trim();
    const trimmedTime = values.eventTime.trim();
    if (!trimmedDate) {
      errors.eventDate = 'Event date is required.';
    }
    if (!trimmedTime) {
      errors.eventTime = 'Event time is required.';
    }

    let startsAtIso: string | null = null;
    if (trimmedDate && trimmedTime) {
      const converted = combineLocalDateTimeToIso(trimmedDate, trimmedTime);
      if (converted.reason === 'invalid_date') {
        errors.eventDate = 'Please enter a valid calendar date.';
      } else if (converted.reason === 'invalid_time') {
        errors.eventTime = 'Please enter a valid local time.';
      } else if (converted.reason === 'nonexistent_dst_time') {
        errors.eventTime =
          'Selected local time does not exist due to a daylight-saving transition.';
      } else if (converted.iso) {
        const startsAtMs = Date.parse(converted.iso);
        if (!Number.isFinite(startsAtMs) || startsAtMs <= nowMs) {
          errors.dateTime = 'Event date and time must be in the future.';
        } else {
          startsAtIso = converted.iso;
        }
      }
    }

    if (
      Object.keys(errors).length > 0 ||
      priceResult.value === null ||
      seatsResult.value === null ||
      startsAtIso === null
    ) {
      return {
        errors,
        createPayload: null,
        updatePayload: null,
        hasChanges: true,
      };
    }

    return {
      errors: {},
      createPayload: {
        eventCode: normalizedCode,
        name: trimmedName,
        venue: trimmedVenue,
        category: trimmedCategory,
        startsAt: startsAtIso,
        ticketPrice: priceResult.value,
        seatsAvailable: seatsResult.value,
      },
      updatePayload: null,
      hasChanges: true,
    };
  }

  // Edit mode
  const original = options.originalEvent;
  if (!original) {
    return {
      errors,
      createPayload: null,
      updatePayload: null,
      hasChanges: false,
    };
  }

  const originalDate = formatIsoToLocalDateInput(original.startsAt);
  const originalTime = formatIsoToLocalTimeInput(original.startsAt);
  const trimmedDate = values.eventDate.trim();
  const trimmedTime = values.eventTime.trim();

  const dateTimeChanged =
    trimmedDate !== originalDate || trimmedTime !== originalTime;

  let nextStartsAtIso: string | undefined;
  if (dateTimeChanged) {
    if (!trimmedDate) {
      errors.eventDate = 'Event date is required.';
    }
    if (!trimmedTime) {
      errors.eventTime = 'Event time is required.';
    }

    if (trimmedDate && trimmedTime) {
      const converted = combineLocalDateTimeToIso(trimmedDate, trimmedTime);
      if (converted.reason === 'invalid_date') {
        errors.eventDate = 'Please enter a valid calendar date.';
      } else if (converted.reason === 'invalid_time') {
        errors.eventTime = 'Please enter a valid local time.';
      } else if (converted.reason === 'nonexistent_dst_time') {
        errors.eventTime =
          'Selected local time does not exist due to a daylight-saving transition.';
      } else if (converted.iso) {
        const nextMs = Date.parse(converted.iso);
        const origMs = Date.parse(original.startsAt);
        if (nextMs !== origMs) {
          if (!Number.isFinite(nextMs) || nextMs <= nowMs) {
            errors.dateTime = 'New date and time must be in the future.';
          } else {
            nextStartsAtIso = converted.iso;
          }
        }
      }
    }
  }

  const updatePayload: UpdateEventInput = {};
  if (normalizedCode !== original.eventCode) {
    updatePayload.eventCode = normalizedCode;
  }
  if (trimmedName !== original.name) {
    updatePayload.name = trimmedName;
  }
  if (trimmedVenue !== original.venue) {
    updatePayload.venue = trimmedVenue;
  }
  if (trimmedCategory !== original.category) {
    updatePayload.category = trimmedCategory;
  }
  if (nextStartsAtIso !== undefined) {
    updatePayload.startsAt = nextStartsAtIso;
  }

  const originalMinorUnits = parseDecimalToMinorUnits(original.ticketPrice);
  const priceChanged =
    priceResult.error !== undefined ||
    (priceResult.minorUnits !== null &&
      originalMinorUnits !== null &&
      priceResult.minorUnits !== originalMinorUnits);

  if (priceResult.value !== null && priceChanged) {
    updatePayload.ticketPrice = priceResult.value;
  }

  const hasChanges =
    Object.keys(updatePayload).length > 0 || dateTimeChanged || priceChanged;

  if (Object.keys(errors).length > 0 || !hasChanges) {
    return {
      errors,
      createPayload: null,
      updatePayload: null,
      hasChanges,
    };
  }

  return {
    errors: {},
    createPayload: null,
    updatePayload,
    hasChanges: true,
  };
}
