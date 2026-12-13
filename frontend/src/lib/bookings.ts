import { hasEventStarted } from '@/lib/date';
import type { BookingHistoryItem, BookingItem } from '@/types/bookings';

export type BookingHistoryFilter = 'all' | 'upcoming' | 'past' | 'cancelled';

export interface BookingSummaryStats {
  total: number;
  upcoming: number;
  cancelled: number;
}

/**
 * Evaluates cancellation eligibility using backend `canCancel` plus current event state.
 */
export function isBookingCancellable(
  booking: BookingHistoryItem,
  nowMs: number = Date.now(),
): boolean {
  return (
    booking.canCancel === true &&
    booking.status === 'CONFIRMED' &&
    booking.event.deletedAt === null &&
    !hasEventStarted(booking.event.startsAt, nowMs)
  );
}

/**
 * Returns true if a booking is a confirmed reservation for an active future event.
 */
export function isUpcomingConfirmedBooking(
  booking: BookingHistoryItem,
  nowMs: number = Date.now(),
): boolean {
  return (
    booking.status === 'CONFIRMED' &&
    booking.event.deletedAt === null &&
    !hasEventStarted(booking.event.startsAt, nowMs)
  );
}

/**
 * Filters booking history records locally while preserving backend ordering.
 */
export function filterBookings(
  bookings: BookingHistoryItem[],
  filter: BookingHistoryFilter,
  nowMs: number = Date.now(),
): BookingHistoryItem[] {
  if (filter === 'all') {
    return bookings;
  }

  if (filter === 'upcoming') {
    return bookings.filter((booking) =>
      isUpcomingConfirmedBooking(booking, nowMs),
    );
  }

  if (filter === 'past') {
    return bookings.filter(
      (booking) =>
        booking.status === 'CONFIRMED' &&
        hasEventStarted(booking.event.startsAt, nowMs),
    );
  }

  return bookings.filter((booking) => booking.status === 'CANCELLED');
}

/**
 * Computes summary counts across the complete retrieved booking collection.
 */
export function computeBookingSummary(
  bookings: BookingHistoryItem[],
  nowMs: number = Date.now(),
): BookingSummaryStats {
  let upcoming = 0;
  let cancelled = 0;

  for (const booking of bookings) {
    if (booking.status === 'CANCELLED') {
      cancelled += 1;
    } else if (isUpcomingConfirmedBooking(booking, nowMs)) {
      upcoming += 1;
    }
  }

  return {
    total: bookings.length,
    upcoming,
    cancelled,
  };
}

/**
 * Safely merges a backend cancellation response (without nested event) into an existing history item.
 */
export function mergeCancelledBooking(
  existing: BookingHistoryItem,
  cancelled: BookingItem,
): BookingHistoryItem {
  return {
    ...existing,
    tickets: cancelled.tickets,
    unitPrice: cancelled.unitPrice,
    totalPrice: cancelled.totalPrice,
    status: cancelled.status,
    bookedAt: cancelled.bookedAt,
    cancelledAt: cancelled.cancelledAt,
    canCancel: false,
  };
}
