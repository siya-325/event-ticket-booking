import { hasEventStarted } from '@/lib/date';
import type { EventItem } from '@/types/events';

export type AdminEventStatusFilter = 'all' | 'upcoming' | 'past' | 'sold_out';
export type AdminDerivedEventStatus = 'upcoming' | 'sold_out' | 'past';

export interface AdminEventSummaryStats {
  total: number;
  upcoming: number;
  past: number;
  soldOut: number;
}

/**
 * Derives display lifecycle status from the latest known event snapshot without timers.
 */
export function getAdminDerivedEventStatus(
  event: EventItem,
  nowMs: number = Date.now(),
): AdminDerivedEventStatus {
  if (hasEventStarted(event.startsAt, nowMs)) {
    return 'past';
  }
  if (event.seatsAvailable <= 0) {
    return 'sold_out';
  }
  return 'upcoming';
}

/**
 * Evaluates whether an event is currently eligible for administrative seat addition.
 */
export function canAddSeatsToEvent(
  event: EventItem,
  nowMs: number = Date.now(),
): boolean {
  return event.deletedAt === null && !hasEventStarted(event.startsAt, nowMs);
}

/**
 * Computes summary counts across the complete unfiltered administrator event collection.
 * Sold out is strictly a subset of Upcoming (past zero-seat events are counted under Past only).
 */
export function computeAdminEventSummary(
  events: EventItem[],
  nowMs: number = Date.now(),
): AdminEventSummaryStats {
  let upcoming = 0;
  let past = 0;
  let soldOut = 0;

  for (const event of events) {
    if (hasEventStarted(event.startsAt, nowMs)) {
      past += 1;
    } else {
      upcoming += 1;
      if (event.seatsAvailable <= 0) {
        soldOut += 1;
      }
    }
  }

  return {
    total: events.length,
    upcoming,
    past,
    soldOut,
  };
}

/**
 * Applies the selected status tab locally to the retrieved administrator event list.
 */
export function filterAdminEventsByStatus(
  events: EventItem[],
  filter: AdminEventStatusFilter,
  nowMs: number = Date.now(),
): EventItem[] {
  if (filter === 'all') {
    return events;
  }

  return events.filter((event) => {
    const started = hasEventStarted(event.startsAt, nowMs);
    if (filter === 'upcoming') {
      return !started;
    }
    if (filter === 'past') {
      return started;
    }
    return !started && event.seatsAvailable <= 0;
  });
}
