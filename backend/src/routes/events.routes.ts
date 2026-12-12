import { Router } from 'express';
import { bookEventHandler } from '../controllers/bookings.controller';
import {
  addSeatsHandler,
  createEventHandler,
  deleteEventHandler,
  listEventsHandler,
  searchEventsHandler,
  updateEventHandler,
} from '../controllers/events.controller';
import { authenticate, requireAdmin } from '../middleware/auth.middleware';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import { bookEventSchema } from '../validators/bookings.validator';
import {
  addSeatsSchema,
  createEventSchema,
  eventIdParamsSchema,
  listEventsQuerySchema,
  searchEventsQuerySchema,
  updateEventSchema,
} from '../validators/events.validator';

const eventsRouter = Router();

eventsRouter.use(authenticate);

eventsRouter.get(
  '/',
  validateQuery(listEventsQuerySchema),
  asyncHandler(listEventsHandler),
);

eventsRouter.get(
  '/search',
  validateQuery(searchEventsQuerySchema),
  asyncHandler(searchEventsHandler),
);

eventsRouter.post(
  '/',
  requireAdmin,
  validateBody(createEventSchema),
  asyncHandler(createEventHandler),
);

eventsRouter.put(
  '/:id',
  requireAdmin,
  validateParams(eventIdParamsSchema),
  validateBody(updateEventSchema),
  asyncHandler(updateEventHandler),
);

eventsRouter.delete(
  '/:id',
  requireAdmin,
  validateParams(eventIdParamsSchema),
  asyncHandler(deleteEventHandler),
);

eventsRouter.post(
  '/:id/book',
  validateParams(eventIdParamsSchema),
  validateBody(bookEventSchema),
  asyncHandler(bookEventHandler),
);

eventsRouter.post(
  '/:id/add-seats',
  requireAdmin,
  validateParams(eventIdParamsSchema),
  validateBody(addSeatsSchema),
  asyncHandler(addSeatsHandler),
);

export default eventsRouter;
