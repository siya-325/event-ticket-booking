import type { Request, Response } from 'express';
import { createEvent } from '../services/events.service';
import { sendSuccess } from '../utils/app-error';
import type { CreateEventInput } from '../validators/events.validator';

export async function createEventHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const event = await createEvent(req.body as CreateEventInput);
  sendSuccess(res, 201, 'Event created successfully.', { event });
}
