import { Router } from 'express';
import {
  createEventHandler,
  listEventsHandler,
  searchEventsHandler,
} from '../controllers/events.controller';
import { authenticate, requireAdmin } from '../middleware/auth.middleware';
import { validateBody, validateQuery } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import {
  createEventSchema,
  listEventsQuerySchema,
  searchEventsQuerySchema,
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

export default eventsRouter;
