import type { Prisma } from '@prisma/client';

/**
 * Acquires a PostgreSQL `FOR UPDATE` row-level lock on the target event inside
 * an active Prisma interactive transaction using the mapped `events` table.
 *
 * Shared locking convention for Phases 3 and 4:
 * - Event updates, event deletions, ticket bookings, seat additions, and booking
 *   cancellations must all acquire this event-row lock before reading or mutating
 *   relevant Event/Booking state.
 * - Operations touching both `events` and `bookings` must lock the event row first
 *   to maintain a consistent lock acquisition order and avoid deadlocks.
 */
export async function lockEventRowForUpdate(
  tx: Prisma.TransactionClient,
  eventId: string,
): Promise<boolean> {
  const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id
    FROM events
    WHERE id = ${eventId}::uuid
    FOR UPDATE
  `;

  return lockedRows.length > 0;
}
