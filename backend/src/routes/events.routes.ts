import { Router } from 'express';
import { createEventHandler } from '../controllers/events.controller';
import { authenticate, requireAdmin } from '../middleware/auth.middleware';
import { validateBody } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import { createEventSchema } from '../validators/events.validator';

const eventsRouter = Router();

eventsRouter.use(authenticate);

eventsRouter.post(
  '/',
  requireAdmin,
  validateBody(createEventSchema),
  asyncHandler(createEventHandler),
);

export default eventsRouter;
