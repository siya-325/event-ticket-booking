import { z } from 'zod';
import { createPositivePgIntSchema } from './events.validator';

export const bookEventSchema = z
  .object({
    tickets: createPositivePgIntSchema('Tickets'),
  })
  .strict();

export type BookEventInput = z.infer<typeof bookEventSchema>;
