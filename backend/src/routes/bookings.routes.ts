import { Router } from 'express';
import { getMyBookingsHandler } from '../controllers/bookings.controller';
import { authenticate } from '../middleware/auth.middleware';
import { validateQuery } from '../middleware/validate.middleware';
import { asyncHandler } from '../utils/async-handler';
import { bookingHistoryQuerySchema } from '../validators/bookings.validator';

const bookingsRouter = Router();

bookingsRouter.use(authenticate);

bookingsRouter.get(
  '/me',
  validateQuery(bookingHistoryQuerySchema),
  asyncHandler(getMyBookingsHandler),
);

export default bookingsRouter;
