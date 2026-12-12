import type { Request, Response } from 'express';
import { bookEventTickets } from '../services/bookings.service';
import { AppError, sendSuccess } from '../utils/app-error';
import type { BookEventInput } from '../validators/bookings.validator';
import type { EventIdParams } from '../validators/events.validator';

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
