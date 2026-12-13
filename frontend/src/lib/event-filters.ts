import { parseDecimalToMinorUnits } from '@/lib/currency';
import {
  parseCalendarDate,
  toLocalNextDayStartIso,
  toLocalStartOfDayIso,
} from '@/lib/date';
import type { EventItem, EventSearchParams } from '@/types/events';

export interface EventFilterValues {
  venue: string;
  category: string;
  startDate: string;
  endDate: string;
  minPrice: string;
  maxPrice: string;
}

export type EventFilterErrors = Partial<
  Record<keyof EventFilterValues, string>
>;

export const INITIAL_EVENT_FILTERS: EventFilterValues = {
  venue: '',
  category: '',
  startDate: '',
  endDate: '',
  minPrice: '',
  maxPrice: '',
};

const BACKEND_PRICE_QUERY_REGEX = /^\d{1,8}(?:\.\d{1,2})?$/;

function validatePriceInput(
  rawValue: string,
  fieldLabel: string,
): string | undefined {
  const trimmed = rawValue.trim();
  if (!trimmed) {
    return undefined;
  }

  if (trimmed.startsWith('-')) {
    return `${fieldLabel} cannot be negative.`;
  }

  if (!/^\d+(?:\.\d*)?$/.test(trimmed)) {
    return `${fieldLabel} must be a valid non-negative number.`;
  }

  const [wholePart = '', fractionalPart = ''] = trimmed.split('.');
  if (fractionalPart.length > 2 || trimmed.endsWith('.')) {
    return `${fieldLabel} can have at most two decimal places.`;
  }

  if (wholePart.length > 8 || !BACKEND_PRICE_QUERY_REGEX.test(trimmed)) {
    return `${fieldLabel} exceeds the maximum supported price (99,999,999.99).`;
  }

  return undefined;
}

/**
 * Validates draft advanced filter values against the backend /api/events/search contract.
 */
export function validateEventFilters(
  values: EventFilterValues,
): EventFilterErrors {
  const errors: EventFilterErrors = {};

  if (values.venue.trim().length > 200) {
    errors.venue = 'Venue filter must not exceed 200 characters.';
  }

  if (values.category.trim().length > 50) {
    errors.category = 'Category filter must not exceed 50 characters.';
  }

  const trimmedStart = values.startDate.trim();
  const trimmedEnd = values.endDate.trim();
  const validStart = trimmedStart ? parseCalendarDate(trimmedStart) : null;
  const validEnd = trimmedEnd ? parseCalendarDate(trimmedEnd) : null;

  if (trimmedStart && !validStart) {
    errors.startDate = 'Please enter a valid start date.';
  }

  if (trimmedEnd && !validEnd) {
    errors.endDate = 'Please enter a valid end date.';
  }

  if (validStart && validEnd && trimmedStart > trimmedEnd) {
    errors.startDate = 'From date cannot be later than Until date.';
  }

  const minPriceError = validatePriceInput(values.minPrice, 'Minimum price');
  if (minPriceError) {
    errors.minPrice = minPriceError;
  }

  const maxPriceError = validatePriceInput(values.maxPrice, 'Maximum price');
  if (maxPriceError) {
    errors.maxPrice = maxPriceError;
  }

  if (!minPriceError && !maxPriceError) {
    const trimmedMin = values.minPrice.trim();
    const trimmedMax = values.maxPrice.trim();
    if (trimmedMin && trimmedMax) {
      const minMinor = parseDecimalToMinorUnits(trimmedMin);
      const maxMinor = parseDecimalToMinorUnits(trimmedMax);
      if (minMinor !== null && maxMinor !== null && minMinor > maxMinor) {
        errors.minPrice = 'Minimum price cannot be greater than maximum price.';
      }
    }
  }

  return errors;
}

export function countActiveAdvancedFilters(filters: EventFilterValues): number {
  return [
    filters.venue.trim(),
    filters.category.trim(),
    filters.startDate.trim(),
    filters.endDate.trim(),
    filters.minPrice.trim(),
    filters.maxPrice.trim(),
  ].filter(Boolean).length;
}

export function hasActiveSearchCriteria(
  name: string,
  filters: EventFilterValues,
): boolean {
  return name.trim().length > 0 || countActiveAdvancedFilters(filters) > 0;
}

/**
 * Builds backend-compatible /api/events/search query parameters using inclusive local calendar boundaries.
 */
export function buildEventSearchParams(
  name: string,
  filters: EventFilterValues,
): EventSearchParams {
  const params: EventSearchParams = {};

  const trimmedName = name.trim();
  if (trimmedName) {
    params.name = trimmedName;
  }

  const trimmedVenue = filters.venue.trim();
  if (trimmedVenue) {
    params.venue = trimmedVenue;
  }

  const trimmedCategory = filters.category.trim();
  if (trimmedCategory) {
    params.category = trimmedCategory;
  }

  const trimmedStartDate = filters.startDate.trim();
  if (trimmedStartDate) {
    const startIso = toLocalStartOfDayIso(trimmedStartDate);
    if (startIso) {
      params.startDate = startIso;
    }
  }

  const trimmedEndDate = filters.endDate.trim();
  if (trimmedEndDate) {
    const endBeforeIso = toLocalNextDayStartIso(trimmedEndDate);
    if (endBeforeIso) {
      params.endBefore = endBeforeIso;
    }
  }

  const trimmedMinPrice = filters.minPrice.trim();
  if (trimmedMinPrice) {
    params.minPrice = trimmedMinPrice;
  }

  const trimmedMaxPrice = filters.maxPrice.trim();
  if (trimmedMaxPrice) {
    params.maxPrice = trimmedMaxPrice;
  }

  return params;
}

/**
 * Derives sorted, case-insensitively deduplicated category labels from unfiltered event data,
 * preserving any currently active category selection even if a refresh temporarily omits it.
 */
export function deriveCategoryOptions(
  events: EventItem[],
  activeCategory?: string,
): string[] {
  const uniqueByLowercase = new Map<string, string>();

  for (const event of events) {
    const trimmed = event.category.trim();
    if (!trimmed) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!uniqueByLowercase.has(key)) {
      uniqueByLowercase.set(key, trimmed);
    }
  }

  const trimmedActive = activeCategory?.trim();
  if (trimmedActive) {
    const activeKey = trimmedActive.toLowerCase();
    if (!uniqueByLowercase.has(activeKey)) {
      uniqueByLowercase.set(activeKey, trimmedActive);
    }
  }

  return Array.from(uniqueByLowercase.values()).sort((a, b) =>
    a.localeCompare(b, undefined, { sensitivity: 'base' }),
  );
}
