import { BookingStatus, Prisma, Role, type Event } from '@prisma/client';
import { lockEventRowForUpdate } from '../lib/event-lock';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/app-error';
import {
  MAX_PG_INT4,
  type CreateEventInput,
  type ListEventsQuery,
  type SearchEventsQuery,
  type UpdateEventInput,
} from '../validators/events.validator';

export interface SerializedEvent {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  ticketPrice: string;
  seatsAvailable: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}

function serializeEvent(event: Event): SerializedEvent {
  return {
    id: event.id,
    eventCode: event.eventCode,
    name: event.name,
    venue: event.venue,
    category: event.category,
    startsAt: event.startsAt.toISOString(),
    ticketPrice: event.ticketPrice.toFixed(2),
    seatsAvailable: event.seatsAvailable,
    createdAt: event.createdAt.toISOString(),
    updatedAt: event.updatedAt.toISOString(),
    deletedAt: event.deletedAt ? event.deletedAt.toISOString() : null,
  };
}

function duplicateEventCodeError(): AppError {
  return new AppError(
    409,
    'EVENT_CODE_ALREADY_EXISTS',
    'An event with this event code already exists.',
  );
}

export function eventNotFoundError(): AppError {
  return new AppError(404, 'EVENT_NOT_FOUND', 'Event not found.');
}

export function eventAlreadyStartedError(message: string): AppError {
  return new AppError(409, 'EVENT_ALREADY_STARTED', message);
}

function invalidFutureDateError(): AppError {
  return new AppError(
    400,
    'INVALID_EVENT_DATE',
    'Event start time must be strictly in the future.',
    [
      {
        field: 'startsAt',
        message: 'Event start time must be strictly in the future.',
      },
    ],
  );
}

function rethrowEventPersistenceError(error: unknown): never {
  if (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  ) {
    throw duplicateEventCodeError();
  }
  throw error;
}

/**
 * Creates a new event after verifying future start time and event code uniqueness.
 */
export async function createEvent(
  input: CreateEventInput,
): Promise<SerializedEvent> {
  if (input.startsAt.getTime() <= Date.now()) {
    throw invalidFutureDateError();
  }

  const existing = await prisma.event.findUnique({
    where: { eventCode: input.eventCode },
    select: { id: true },
  });

  if (existing) {
    throw duplicateEventCodeError();
  }

  try {
    const created = await prisma.event.create({
      data: {
        eventCode: input.eventCode,
        name: input.name,
        venue: input.venue,
        category: input.category,
        startsAt: input.startsAt,
        ticketPrice: input.ticketPrice,
        seatsAvailable: input.seatsAvailable,
      },
    });

    return serializeEvent(created);
  } catch (error) {
    rethrowEventPersistenceError(error);
  }
}

export interface EventListResult {
  events: SerializedEvent[];
  total: number;
}

function escapeLikePattern(value: string): string {
  return value.replace(/[\\%_]/g, '\\$&');
}

async function queryEvents(
  filters: Partial<SearchEventsQuery> & { includePast: boolean },
  userRole: Role,
): Promise<EventListResult> {
  if (filters.includePast && userRole !== Role.ADMIN) {
    throw new AppError(
      403,
      'FORBIDDEN',
      'Only administrators can view past events.',
    );
  }

  const now = new Date();
  const andConditions: Prisma.EventWhereInput[] = [{ deletedAt: null }];

  if (!filters.includePast) {
    andConditions.push({ startsAt: { gt: now } });
  }

  if (filters.name !== undefined) {
    andConditions.push({
      name: { contains: escapeLikePattern(filters.name), mode: 'insensitive' },
    });
  }

  if (filters.venue !== undefined) {
    andConditions.push({
      venue: {
        contains: escapeLikePattern(filters.venue),
        mode: 'insensitive',
      },
    });
  }

  if (filters.category !== undefined) {
    andConditions.push({
      category: {
        equals: escapeLikePattern(filters.category),
        mode: 'insensitive',
      },
    });
  }

  if (filters.minPrice !== undefined) {
    andConditions.push({ ticketPrice: { gte: filters.minPrice } });
  }

  if (filters.maxPrice !== undefined) {
    andConditions.push({ ticketPrice: { lte: filters.maxPrice } });
  }

  if (filters.startDate !== undefined) {
    andConditions.push({ startsAt: { gte: filters.startDate.date } });
  }

  const upperBoundary = filters.endDate ?? filters.endBefore;
  if (upperBoundary !== undefined) {
    andConditions.push({
      startsAt: upperBoundary.isExclusive
        ? { lt: upperBoundary.date }
        : { lte: upperBoundary.date },
    });
  }

  const events = await prisma.event.findMany({
    where: { AND: andConditions },
    orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
  });

  return {
    events: events.map(serializeEvent),
    total: events.length,
  };
}

/**
 * Lists non-deleted upcoming events (or all non-deleted events when an admin requests includePast).
 */
export async function listEvents(
  query: ListEventsQuery,
  userRole: Role,
): Promise<EventListResult> {
  return queryEvents(query, userRole);
}

/**
 * Searches non-deleted events using combined AND filters and validated date/price boundaries.
 */
export async function searchEvents(
  query: SearchEventsQuery,
  userRole: Role,
): Promise<EventListResult> {
  return queryEvents(query, userRole);
}

/**
 * Acquires the shared PostgreSQL FOR UPDATE event lock and loads the non-deleted event record.
 */
export async function loadLockedActiveEvent(
  tx: Prisma.TransactionClient,
  eventId: string,
): Promise<Event> {
  const locked = await lockEventRowForUpdate(tx, eventId);
  if (!locked) {
    throw eventNotFoundError();
  }

  const existing = await tx.event.findUnique({
    where: { id: eventId },
  });

  if (!existing || existing.deletedAt !== null) {
    throw eventNotFoundError();
  }

  return existing;
}

/**
 * Partially updates an existing non-deleted event under a PostgreSQL FOR UPDATE row lock.
 */
export async function updateEvent(
  eventId: string,
  input: UpdateEventInput,
): Promise<SerializedEvent> {
  return prisma.$transaction(async (tx) => {
    const existing = await loadLockedActiveEvent(tx, eventId);
    const now = new Date();

    if (input.startsAt !== undefined) {
      const startsAtChanged =
        input.startsAt.getTime() !== existing.startsAt.getTime();
      if (startsAtChanged && input.startsAt.getTime() <= now.getTime()) {
        throw invalidFutureDateError();
      }
    }

    if (
      input.eventCode !== undefined &&
      input.eventCode !== existing.eventCode
    ) {
      const conflicting = await tx.event.findUnique({
        where: { eventCode: input.eventCode },
        select: { id: true },
      });

      if (conflicting) {
        throw duplicateEventCodeError();
      }
    }

    try {
      const updated = await tx.event.update({
        where: { id: eventId },
        data: {
          ...(input.eventCode !== undefined
            ? { eventCode: input.eventCode }
            : {}),
          ...(input.name !== undefined ? { name: input.name } : {}),
          ...(input.venue !== undefined ? { venue: input.venue } : {}),
          ...(input.category !== undefined ? { category: input.category } : {}),
          ...(input.startsAt !== undefined ? { startsAt: input.startsAt } : {}),
          ...(input.ticketPrice !== undefined
            ? { ticketPrice: input.ticketPrice }
            : {}),
        },
      });

      return serializeEvent(updated);
    } catch (error) {
      rethrowEventPersistenceError(error);
    }
  });
}

/**
 * Soft-deletes an existing non-deleted event under a PostgreSQL FOR UPDATE row lock.
 */
export async function deleteEvent(eventId: string): Promise<void> {
  await prisma.$transaction(async (tx) => {
    const existing = await loadLockedActiveEvent(tx, eventId);
    const now = new Date();
    const isUpcoming = existing.startsAt.getTime() > now.getTime();

    if (isUpcoming) {
      const confirmedBooking = await tx.booking.findFirst({
        where: {
          eventId,
          status: BookingStatus.CONFIRMED,
        },
        select: { id: true },
      });

      if (confirmedBooking) {
        throw new AppError(
          409,
          'EVENT_HAS_ACTIVE_BOOKINGS',
          'Event cannot be deleted because confirmed bookings exist.',
        );
      }
    }

    await tx.event.update({
      where: { id: eventId },
      data: { deletedAt: now },
    });
  });
}

export interface AddSeatsResult {
  eventId: string;
  seatsAdded: number;
  seatsAvailable: number;
}

/**
 * Adds seats to an upcoming non-deleted event under a PostgreSQL FOR UPDATE row lock
 * while enforcing INT4 bounds across available and confirmed ticket capacity.
 */
export async function addEventSeats(
  eventId: string,
  seats: number,
): Promise<AddSeatsResult> {
  return prisma.$transaction(async (tx) => {
    const existing = await loadLockedActiveEvent(tx, eventId);
    const now = new Date();

    if (existing.startsAt.getTime() <= now.getTime()) {
      throw eventAlreadyStartedError(
        'Cannot add seats to an event that has already started.',
      );
    }

    const confirmedAggregate = await tx.booking.aggregate({
      where: {
        eventId,
        status: BookingStatus.CONFIRMED,
      },
      _sum: {
        tickets: true,
      },
    });

    const confirmedTickets = confirmedAggregate._sum.tickets ?? 0;
    const maxCapacity = BigInt(MAX_PG_INT4);
    const projectedAvailable = BigInt(existing.seatsAvailable) + BigInt(seats);
    const projectedTotalCapacity =
      projectedAvailable + BigInt(confirmedTickets);

    if (
      projectedAvailable > maxCapacity ||
      projectedTotalCapacity > maxCapacity
    ) {
      throw new AppError(
        409,
        'SEAT_CAPACITY_LIMIT_EXCEEDED',
        'Adding seats would exceed the maximum supported event seat capacity.',
      );
    }

    const updated = await tx.event.update({
      where: { id: eventId },
      data: {
        seatsAvailable: { increment: seats },
      },
      select: {
        id: true,
        seatsAvailable: true,
      },
    });

    return {
      eventId: updated.id,
      seatsAdded: seats,
      seatsAvailable: updated.seatsAvailable,
    };
  });
}
