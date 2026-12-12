import { z } from 'zod';
import { MAX_PG_INT4 } from './events.validator';

export const bookEventSchema = z
  .object({
    tickets: z
      .number({
        required_error: 'Ticket quantity is required.',
        invalid_type_error: 'Tickets must be a whole JSON number.',
      })
      .finite('Tickets must be a finite JSON number.')
      .int('Tickets must be a whole number.')
      .min(1, 'Tickets must be at least 1.')
      .max(MAX_PG_INT4, 'Tickets exceeds the supported integer column limit.'),
  })
  .strict();

export type BookEventInput = z.infer<typeof bookEventSchema>;
