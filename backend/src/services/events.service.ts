import { Prisma, Role, type Event } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/app-error';
import type {
  CreateEventInput,
  ListEventsQuery,
  SearchEventsQuery,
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
    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === 'P2002'
    ) {
      throw duplicateEventCodeError();
    }
    throw error;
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
