import { Router } from 'express';
import {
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
import {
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

export default eventsRouter;
