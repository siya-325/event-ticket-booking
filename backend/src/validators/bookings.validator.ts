import { z } from 'zod';
import { createPositivePgIntSchema } from './events.validator';

export const bookEventSchema = z
  .object({
    tickets: createPositivePgIntSchema('Tickets'),
  })
  .strict();

export const bookingHistoryQuerySchema = z.object({}).strict();

export type BookEventInput = z.infer<typeof bookEventSchema>;
