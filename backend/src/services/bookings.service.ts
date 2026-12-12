import { BookingStatus, Prisma, type Booking } from '@prisma/client';
import { prisma } from '../lib/prisma';
import { AppError } from '../utils/app-error';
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
    cancelledAt: booking.cancelledAt
      ? booking.cancelledAt.toISOString()
      : null,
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
