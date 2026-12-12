import { z } from 'zod';
import { createPositivePgIntSchema } from './events.validator';

export const bookEventSchema = z
  .object({
    tickets: createPositivePgIntSchema('Tickets'),
  })
  .strict();

export const emptyQuerySchema = z.object({}).strict();

export const bookingIdParamsSchema = z
  .object({
    id: z.string().uuid('Booking ID must be a valid UUID.'),
  })
  .strict();

export const cancelBookingBodySchema = z.preprocess(
  (value) => (value === undefined ? {} : value),
  z.object({}).strict(),
);

export type BookEventInput = z.infer<typeof bookEventSchema>;
export type BookingIdParams = z.infer<typeof bookingIdParamsSchema>;
