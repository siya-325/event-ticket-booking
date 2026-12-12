import { BookingStatus, Prisma, type Booking } from '@prisma/client';
import { lockEventRowForUpdate } from '../lib/event-lock';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/app-error';
import { MAX_PG_INT4 } from '../validators/events.validator';
import {
  eventAlreadyStartedError,
  loadLockedActiveEvent,
} from './events.service';

const MAX_DECIMAL_18_2 = new Prisma.Decimal('9999999999999999.99');

export interface SerializedBooking {
  id: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPrice: string;
  totalPrice: string;
  status: BookingStatus;
  bookedAt: string;
  cancelledAt: string | null;
}

export interface BookEventResult {
  booking: SerializedBooking;
  seatsAvailable: number;
}

export interface SerializedBookingHistoryEvent {
  id: string;
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  startsAt: string;
  deletedAt: string | null;
}

export interface SerializedBookingHistoryItem extends SerializedBooking {
  canCancel: boolean;
  event: SerializedBookingHistoryEvent;
}

export interface BookingHistoryResult {
  bookings: SerializedBookingHistoryItem[];
  total: number;
}

function serializeBooking(booking: Booking): SerializedBooking {
  return {
    id: booking.id,
    userId: booking.userId,
    eventId: booking.eventId,
    tickets: booking.tickets,
    unitPrice: booking.unitPrice.toFixed(2),
    totalPrice: booking.totalPrice.toFixed(2),
    status: booking.status,
    bookedAt: booking.bookedAt.toISOString(),
    cancelledAt: booking.cancelledAt ? booking.cancelledAt.toISOString() : null,
  };
}

/**
 * Returns all historical and upcoming bookings owned by the authenticated user.
 */
export async function getUserBookingHistory(
  userId: string,
): Promise<BookingHistoryResult> {
  const nowMs = Date.now();
  const bookings = await prisma.booking.findMany({
    where: { userId },
    orderBy: [{ bookedAt: 'desc' }, { id: 'desc' }],
    select: {
      id: true,
      userId: true,
      eventId: true,
      tickets: true,
      unitPrice: true,
      totalPrice: true,
      status: true,
      bookedAt: true,
      cancelledAt: true,
      event: {
        select: {
          id: true,
          eventCode: true,
          name: true,
          venue: true,
          category: true,
          startsAt: true,
          deletedAt: true,
        },
      },
    },
  });

  const serializedBookings = bookings.map((record) => {
    const canCancel =
      record.status === BookingStatus.CONFIRMED &&
      record.event.deletedAt === null &&
      record.event.startsAt.getTime() > nowMs;

    return {
      ...serializeBooking(record),
      canCancel,
      event: {
        id: record.event.id,
        eventCode: record.event.eventCode,
        name: record.event.name,
        venue: record.event.venue,
        category: record.event.category,
        startsAt: record.event.startsAt.toISOString(),
        deletedAt: record.event.deletedAt
          ? record.event.deletedAt.toISOString()
          : null,
      },
    };
  });

  return {
    bookings: serializedBookings,
    total: serializedBookings.length,
  };
}

/**
 * Books tickets for an upcoming event inside one PostgreSQL row-locked transaction.
 */
export async function bookEventTickets(
  userId: string,
  eventId: string,
  tickets: number,
): Promise<BookEventResult> {
  return prisma.$transaction(async (tx) => {
    const event = await loadLockedActiveEvent(tx, eventId);
    const now = new Date();

    if (event.startsAt.getTime() <= now.getTime()) {
      throw eventAlreadyStartedError(
        'Cannot book tickets for an event that has already started.',
      );
    }

    if (event.seatsAvailable < tickets) {
      throw new AppError(
        409,
        'INSUFFICIENT_SEATS',
        event.seatsAvailable === 0
          ? 'This event is sold out (0 seats available).'
          : `Only ${event.seatsAvailable} seat(s) available for this event.`,
        [
          {
            field: 'tickets',
            message: `Requested ${tickets} ticket(s), but only ${event.seatsAvailable} seat(s) available.`,
          },
        ],
      );
    }

    const unitPrice = event.ticketPrice;
    const totalPrice = unitPrice.mul(tickets);

    if (totalPrice.gt(MAX_DECIMAL_18_2)) {
      throw new AppError(
        400,
        'BOOKING_TOTAL_LIMIT_EXCEEDED',
        'Total booking amount exceeds the maximum supported monetary limit.',
        [
          {
            field: 'tickets',
            message:
              'Total booking amount exceeds the supported Decimal(18, 2) maximum.',
          },
        ],
      );
    }

    const decrementResult = await tx.event.updateMany({
      where: {
        id: eventId,
        deletedAt: null,
        seatsAvailable: { gte: tickets },
      },
      data: {
        seatsAvailable: { decrement: tickets },
      },
    });

    if (decrementResult.count !== 1) {
      throw new AppError(
        409,
        'INSUFFICIENT_SEATS',
        'Insufficient seats available for this event.',
      );
    }

    const updatedEvent = await tx.event.findUniqueOrThrow({
      where: { id: eventId },
      select: { seatsAvailable: true },
    });

    const booking = await tx.booking.create({
      data: {
        userId,
        eventId,
        tickets,
        unitPrice,
        totalPrice,
        status: BookingStatus.CONFIRMED,
        bookedAt: now,
        cancelledAt: null,
      },
    });

    return {
      booking: serializeBooking(booking),
      seatsAvailable: updatedEvent.seatsAvailable,
    };
  });
}

export type CancelBookingResult = BookEventResult;

function bookingNotFoundError(): AppError {
  return new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found.');
}

function bookingForbiddenError(): AppError {
  return new AppError(
    403,
    'FORBIDDEN',
    'You do not have permission to cancel this booking.',
  );
}

function bookingAlreadyCancelledError(): AppError {
  return new AppError(
    409,
    'BOOKING_ALREADY_CANCELLED',
    'This booking has already been cancelled.',
  );
}

/**
 * Cancels an eligible confirmed booking and restores its tickets inside a shared event-locked transaction.
 */
export async function cancelBooking(
  userId: string,
  bookingId: string,
): Promise<CancelBookingResult> {
  const preliminaryBooking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      userId: true,
      eventId: true,
    },
  });

  if (!preliminaryBooking) {
    throw bookingNotFoundError();
  }

  if (preliminaryBooking.userId !== userId) {
    throw bookingForbiddenError();
  }

  return prisma.$transaction(async (tx) => {
    const locked = await lockEventRowForUpdate(tx, preliminaryBooking.eventId);

    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
    });

    if (!booking) {
      throw bookingNotFoundError();
    }

    if (booking.userId !== userId) {
      throw bookingForbiddenError();
    }

    if (booking.status !== BookingStatus.CONFIRMED) {
      throw bookingAlreadyCancelledError();
    }

    const event = await tx.event.findUnique({
      where: { id: preliminaryBooking.eventId },
    });
    const now = new Date();

    if (!locked || !event || event.deletedAt !== null) {
      throw new AppError(
        409,
        'EVENT_UNAVAILABLE',
        'Cannot cancel booking because the associated event is unavailable.',
      );
    }

    if (event.startsAt.getTime() <= now.getTime()) {
      throw eventAlreadyStartedError(
        'Cannot cancel booking for an event that has already started.',
      );
    }

    const projectedAvailable =
      BigInt(event.seatsAvailable) + BigInt(booking.tickets);
    if (projectedAvailable > BigInt(MAX_PG_INT4)) {
      throw new AppError(
        409,
        'SEAT_CAPACITY_LIMIT_EXCEEDED',
        'Restoring seats would exceed the maximum supported event seat capacity.',
      );
    }

    const cancelResult = await tx.booking.updateMany({
      where: {
        id: booking.id,
        userId,
        status: BookingStatus.CONFIRMED,
      },
      data: {
        status: BookingStatus.CANCELLED,
        cancelledAt: now,
      },
    });

    if (cancelResult.count !== 1) {
      throw bookingAlreadyCancelledError();
    }

    const updatedEvent = await tx.event.update({
      where: { id: event.id },
      data: {
        seatsAvailable: { increment: booking.tickets },
      },
      select: {
        seatsAvailable: true,
      },
    });

    const cancelledBooking = await tx.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });

    return {
      booking: serializeBooking(cancelledBooking),
      seatsAvailable: updatedEvent.seatsAvailable,
    };
  });
}
