import type { Request, Response } from 'express';
import {
  addEventSeats,
  createEvent,
  deleteEvent,
  listEvents,
  searchEvents,
  updateEvent,
} from '../services/events.service';
import { AppError, sendSuccess } from '../utils/app-error';
import type {
  AddSeatsInput,
  CreateEventInput,
  EventIdParams,
  ListEventsQuery,
  SearchEventsQuery,
  UpdateEventInput,
} from '../validators/events.validator';

export async function createEventHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const event = await createEvent(req.body as CreateEventInput);
  sendSuccess(res, 201, 'Event created successfully.', { event });
}

export async function listEventsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const result = await listEvents(
    req.query as unknown as ListEventsQuery,
    req.user.role,
  );
  sendSuccess(res, 200, 'Events retrieved successfully.', result);
}

export async function searchEventsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  if (!req.user) {
    throw new AppError(401, 'UNAUTHORIZED', 'Authentication is required.');
  }

  const result = await searchEvents(
    req.query as unknown as SearchEventsQuery,
    req.user.role,
  );
  sendSuccess(res, 200, 'Events retrieved successfully.', result);
}

export async function updateEventHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { id } = req.params as EventIdParams;
  const event = await updateEvent(id, req.body as UpdateEventInput);
  sendSuccess(res, 200, 'Event updated successfully.', { event });
}

export async function deleteEventHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { id } = req.params as EventIdParams;
  await deleteEvent(id);
  res.status(200).json({
    success: true,
    message: 'Event deleted successfully.',
  });
}

export async function addSeatsHandler(
  req: Request,
  res: Response,
): Promise<void> {
  const { id } = req.params as EventIdParams;
  const { seats } = req.body as AddSeatsInput;
  const result = await addEventSeats(id, seats);
  sendSuccess(res, 200, 'Seats added successfully.', result);
}
