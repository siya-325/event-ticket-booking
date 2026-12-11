import { Prisma, type Event } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/app-error';
import type { CreateEventInput } from '../validators/events.validator';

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
