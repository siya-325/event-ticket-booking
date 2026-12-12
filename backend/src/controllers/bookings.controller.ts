import type { Request, Response } from 'express';
import {
  bookEventTickets,
  cancelBooking,
  getUserBookingHistory,
} from '../services/bookings.service';
import { AppError, sendSuccess } from '../utils/app-error';
import type {
  BookEventInput,
  BookingIdParams,
} from '../validators/bookings.validator';
import type { EventIdParams } from '../validators/events.validator';

export async function getMyBookingsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const result = await getUserBookingHistory(req.user.id);
  sendSuccess(res, 200, 'Bookings retrieved successfully.', result);
}

export async function bookEventHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const { id } = req.params as EventIdParams;
  const { tickets } = req.body as BookEventInput;
  const result = await bookEventTickets(req.user.id, id, tickets);
  sendSuccess(res, 201, 'Booking confirmed successfully.', result);
}

export async function cancelBookingHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const { id } = req.params as BookingIdParams;
  const result = await cancelBooking(req.user.id, id);
  sendSuccess(res, 200, 'Booking cancelled successfully.', result);
}
