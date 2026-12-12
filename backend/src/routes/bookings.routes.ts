import { Router } from 'express';
import {
  cancelBookingHandler,
  getMyBookingsHandler,
} from '../controllers/bookings.controller';
import { authenticate } from '../middleware/auth.middleware';
import {
  validateBody,
  validateParams,
  validateQuery,
} from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import {
  bookingIdParamsSchema,
  cancelBookingBodySchema,
  emptyQuerySchema,
} from '../validators/bookings.validator';

const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.get(
  '/me',
  validateQuery(emptyQuerySchema),
  asyncHandler(getMyBookingsHandler),
);

bookingsRouter.post(
  '/:id/cancel',
  validateParams(bookingIdParamsSchema),
  validateQuery(emptyQuerySchema),
  validateBody(cancelBookingBodySchema),
  asyncHandler(cancelBookingHandler),
);

export default bookingsRouter;
