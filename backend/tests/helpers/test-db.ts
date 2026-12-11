import { verifyTestDatabaseSafety } from '../../src/lib/db-safety';
import { prisma } from '../../src/lib/prisma';

/**
 * Verifies test DB isolation before safely clearing bookings, events, and users in FK order.
 */
export async function cleanTestDatabase(): Promise<void> {
  await verifyTestDatabaseSafety(prisma);
  await prisma.booking.deleteMany();
  await prisma.event.deleteMany();
  await prisma.user.deleteMany();
}
