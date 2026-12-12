import { BookingStatus, Prisma, Role } from '@prisma/client';
import request from 'supertest';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import app from '../src/app';
import { verifyTestDatabaseSafety } from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { cleanTestDatabase } from './helpers/test-db';

const MAX_PG_INT4 = 2_147_483_647;
const ISO_UTC_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

interface FixtureUser {
  id: string;
  token: string;
}

async function createUserFixture(
  role: Role,
  emailSuffix: string,
): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      name: role === Role.ADMIN ? 'Cancel Admin' : 'Cancel User',
      email: `cancel-${role.toLowerCase()}-${emailSuffix}@example.com`,
      passwordHash: 'not-used-for-bearer-token-tests',
      role,
    },
    select: { id: true },
  });

  return {
    id: user.id,
    token: signAccessToken(user.id),
  };
}

async function createEventRecord(
  overrides: Partial<{
    eventCode: string;
    name: string;
    venue: string;
    category: string;
    startsAt: Date;
    ticketPrice: string;
    seatsAvailable: number;
    deletedAt: Date | null;
  }> = {},
) {
  return prisma.event.create({
    data: {
      eventCode: overrides.eventCode ?? 'EVT-CAN-001',
      name: overrides.name ?? 'Cancellation Test Event',
      venue: overrides.venue ?? 'Main Hall',
      category: overrides.category ?? 'Concert',
      startsAt: overrides.startsAt ?? new Date('2027-07-01T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '500.00'),
      seatsAvailable: overrides.seatsAvailable ?? 10,
      deletedAt: overrides.deletedAt ?? null,
    },
  });
}

async function createBookingRecord(input: {
  userId: string;
  eventId: string;
  tickets: number;
  unitPrice?: string;
  totalPrice?: string;
  status?: BookingStatus;
  bookedAt?: Date;
  cancelledAt?: Date | null;
}) {
  const unitPrice = input.unitPrice ?? '500.00';
  const totalPrice =
    input.totalPrice ??
    new Prisma.Decimal(unitPrice).mul(input.tickets).toFixed(2);

  return prisma.booking.create({
    data: {
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      unitPrice: new Prisma.Decimal(unitPrice),
      totalPrice: new Prisma.Decimal(totalPrice),
      status: input.status ?? BookingStatus.CONFIRMED,
      bookedAt: input.bookedAt ?? new Date('2026-12-12T10:00:00.000Z'),
      cancelledAt: input.cancelledAt ?? null,
    },
  });
}

describe('Transactional Booking Cancellation Endpoint (POST /api/bookings/:id/cancel)', () => {
  beforeAll(async () => {
    await verifyTestDatabaseSafety(prisma);
  });

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await prisma.$disconnect();
  });

  describe('Successful cancellations', () => {
    it('allows a regular user to cancel their own eligible booking with absent body, restores seats, preserves snapshots, and updates history canCancel', async () => {
      const user = await createUserFixture(Role.USER, 'user-success');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-USER',
        ticketPrice: '500.00',
        seatsAvailable: 6,
      });
      const bookedAt = new Date('2026-12-12T10:00:00.000Z');
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 4,
        unitPrice: '500.00',
        totalPrice: '2000.00',
        bookedAt,
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Booking cancelled successfully.',
        data: {
          booking: {
            id: booking.id,
            userId: user.id,
            eventId: event.id,
            tickets: 4,
            unitPrice: '500.00',
            totalPrice: '2000.00',
            status: BookingStatus.CANCELLED,
            bookedAt: bookedAt.toISOString(),
            cancelledAt: expect.stringMatching(ISO_UTC_REGEX),
          },
          seatsAvailable: 10,
        },
      });

      const persistedBookings = await prisma.booking.findMany({
        where: { eventId: event.id },
      });
      expect(persistedBookings).toHaveLength(1);
      expect(persistedBookings[0].id).toBe(booking.id);
      expect(persistedBookings[0].status).toBe(BookingStatus.CANCELLED);
      expect(persistedBookings[0].cancelledAt).toBeInstanceOf(Date);
      expect(persistedBookings[0].tickets).toBe(4);
      expect(persistedBookings[0].unitPrice.toFixed(2)).toBe('500.00');
      expect(persistedBookings[0].totalPrice.toFixed(2)).toBe('2000.00');
      expect(persistedBookings[0].bookedAt.toISOString()).toBe(
        bookedAt.toISOString(),
      );

      const persistedEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(persistedEvent.seatsAvailable).toBe(10);

      const historyRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.bookings).toHaveLength(1);
      expect(historyRes.body.data.bookings[0]).toMatchObject({
        id: booking.id,
        status: BookingStatus.CANCELLED,
        canCancel: false,
      });
    });

    it('allows an administrator to cancel their own eligible booking with an empty JSON body', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'admin-success');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-ADM',
        ticketPrice: '750.00',
        seatsAvailable: 12,
      });
      const booking = await createBookingRecord({
        userId: admin.id,
        eventId: event.id,
        tickets: 3,
        unitPrice: '750.00',
        totalPrice: '2250.00',
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({});

      expect(response.status).toBe(200);
      expect(response.body.data.booking.status).toBe(BookingStatus.CANCELLED);
      expect(response.body.data.seatsAvailable).toBe(15);

      const persistedEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(persistedEvent.seatsAvailable).toBe(15);
    });

    it('allows cancellation before the event starts on the same calendar day and supports free-event bookings', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T10:00:00.000Z'),
      });

      const user = await createUserFixture(Role.USER, 'sameday-free');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-SAMEDAY',
        startsAt: new Date('2026-12-12T20:00:00.000Z'),
        ticketPrice: '0.00',
        seatsAvailable: 5,
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPrice: '0.00',
        totalPrice: '0.00',
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body.data.booking).toMatchObject({
        id: booking.id,
        unitPrice: '0.00',
        totalPrice: '0.00',
        status: BookingStatus.CANCELLED,
        cancelledAt: '2026-12-12T10:00:00.000Z',
      });
      expect(response.body.data.seatsAvailable).toBe(7);
    });

    it('allows cancellation when restoring tickets brings seatsAvailable exactly to MAX_PG_INT4', async () => {
      const user = await createUserFixture(Role.USER, 'max-int-ok');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-MAX-OK',
        seatsAvailable: MAX_PG_INT4 - 5,
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 5,
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body.data.seatsAvailable).toBe(MAX_PG_INT4);

      const persistedEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(persistedEvent.seatsAvailable).toBe(MAX_PG_INT4);
    });
  });

  describe('Authentication, ownership, and input validation', () => {
    it('rejects unauthenticated cancellation requests with 401 UNAUTHORIZED', async () => {
      const user = await createUserFixture(Role.USER, 'unauth-owner');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-UNAUTH',
        seatsAvailable: 8,
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 2,
      });

      const response = await request(app).post(
        `/api/bookings/${booking.id}/cancel`,
      );

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbBooking.cancelledAt).toBeNull();
      expect(dbEvent.seatsAvailable).toBe(8);
    });

    it('returns 400 VALIDATION_ERROR for an invalid booking UUID', async () => {
      const user = await createUserFixture(Role.USER, 'bad-uuid');

      const response = await request(app)
        .post('/api/bookings/not-a-valid-uuid/cancel')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('returns 404 BOOKING_NOT_FOUND for a nonexistent booking UUID', async () => {
      const user = await createUserFixture(Role.USER, 'not-found');

      const response = await request(app)
        .post('/api/bookings/00000000-0000-4000-8000-000000000000/cancel')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(404);
      expect(response.body.error.code).toBe('BOOKING_NOT_FOUND');
    });

    it('returns 403 FORBIDDEN when another regular user or an administrator attempts to cancel someone else booking', async () => {
      const owner = await createUserFixture(Role.USER, 'owner-403');
      const otherUser = await createUserFixture(Role.USER, 'attacker-403');
      const admin = await createUserFixture(Role.ADMIN, 'admin-403');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-403',
        seatsAvailable: 8,
      });
      const booking = await createBookingRecord({
        userId: owner.id,
        eventId: event.id,
        tickets: 2,
      });

      const userAttempt = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${otherUser.token}`);
      expect(userAttempt.status).toBe(403);
      expect(userAttempt.body.error.code).toBe('FORBIDDEN');

      const adminAttempt = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminAttempt.status).toBe(403);
      expect(adminAttempt.body.error.code).toBe('FORBIDDEN');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbBooking.cancelledAt).toBeNull();
      expect(dbEvent.seatsAvailable).toBe(8);
    });

    it('rejects unsupported request fields, quantity overrides, ownership overrides, and non-object payloads with 400 VALIDATION_ERROR', async () => {
      const owner = await createUserFixture(Role.USER, 'fields-owner');
      const other = await createUserFixture(Role.USER, 'fields-other');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-FIELDS',
        seatsAvailable: 10,
      });
      const booking = await createBookingRecord({
        userId: owner.id,
        eventId: event.id,
        tickets: 3,
      });

      const invalidBodies: unknown[] = [
        { tickets: 1 },
        { userId: other.id },
        { eventId: event.id },
        { unitPrice: '0.00' },
        { totalPrice: '0.00' },
        { status: 'CANCELLED' },
        { unsupportedField: true },
        ['unexpected'],
      ];

      for (const payload of invalidBodies) {
        const res = await request(app)
          .post(`/api/bookings/${booking.id}/cancel`)
          .set('Authorization', `Bearer ${owner.token}`)
          .send(payload as Record<string, unknown>);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const queryOverrideRes = await request(app)
        .post(`/api/bookings/${booking.id}/cancel?userId=${other.id}`)
        .set('Authorization', `Bearer ${owner.token}`);
      expect(queryOverrideRes.status).toBe(400);
      expect(queryOverrideRes.body.error.code).toBe('VALIDATION_ERROR');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbBooking.cancelledAt).toBeNull();
      expect(dbEvent.seatsAvailable).toBe(10);
    });
  });

  describe('Business rules and capacity protection', () => {
    it('rejects cancelling an already cancelled booking with 409 BOOKING_ALREADY_CANCELLED without restoring seats twice', async () => {
      const user = await createUserFixture(Role.USER, 'double-cancel');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-DOUBLE',
        seatsAvailable: 6,
      });
      const originalCancelledAt = new Date('2026-12-12T11:00:00.000Z');
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 4,
        status: BookingStatus.CANCELLED,
        cancelledAt: originalCancelledAt,
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('BOOKING_ALREADY_CANCELLED');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CANCELLED);
      expect(dbBooking.cancelledAt?.toISOString()).toBe(
        originalCancelledAt.toISOString(),
      );
      expect(dbEvent.seatsAvailable).toBe(6);
    });

    it('rejects past events and events starting at the exact current instant with 409 EVENT_ALREADY_STARTED', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });

      const user = await createUserFixture(Role.USER, 'started-cancel');
      const pastEvent = await createEventRecord({
        eventCode: 'EVT-CAN-PAST',
        startsAt: new Date('2026-12-12T11:59:59.000Z'),
        seatsAvailable: 10,
      });
      const exactEvent = await createEventRecord({
        eventCode: 'EVT-CAN-EXACT',
        startsAt: new Date('2026-12-12T12:00:00.000Z'),
        seatsAvailable: 10,
      });

      const pastBooking = await createBookingRecord({
        userId: user.id,
        eventId: pastEvent.id,
        tickets: 2,
      });
      const exactBooking = await createBookingRecord({
        userId: user.id,
        eventId: exactEvent.id,
        tickets: 3,
      });

      const pastRes = await request(app)
        .post(`/api/bookings/${pastBooking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(pastRes.status).toBe(409);
      expect(pastRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const exactRes = await request(app)
        .post(`/api/bookings/${exactBooking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(exactRes.status).toBe(409);
      expect(exactRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const [dbPastBooking, dbExactBooking, dbPastEvent, dbExactEvent] =
        await Promise.all([
          prisma.booking.findUniqueOrThrow({ where: { id: pastBooking.id } }),
          prisma.booking.findUniqueOrThrow({ where: { id: exactBooking.id } }),
          prisma.event.findUniqueOrThrow({ where: { id: pastEvent.id } }),
          prisma.event.findUniqueOrThrow({ where: { id: exactEvent.id } }),
        ]);

      expect(dbPastBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbPastBooking.cancelledAt).toBeNull();
      expect(dbExactBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbExactBooking.cancelledAt).toBeNull();
      expect(dbPastEvent.seatsAvailable).toBe(10);
      expect(dbExactEvent.seatsAvailable).toBe(10);
    });

    it('rejects cancellation for a soft-deleted event with 409 EVENT_UNAVAILABLE without mutating DB', async () => {
      const user = await createUserFixture(Role.USER, 'deleted-event-cancel');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-DEL',
        startsAt: new Date('2027-08-01T18:00:00.000Z'),
        seatsAvailable: 10,
        deletedAt: new Date('2026-12-12T09:00:00.000Z'),
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 2,
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('EVENT_UNAVAILABLE');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbBooking.cancelledAt).toBeNull();
      expect(dbEvent.seatsAvailable).toBe(10);
    });

    it('rejects cancellation defensively with 409 SEAT_CAPACITY_LIMIT_EXCEEDED when restoration would overflow MAX_PG_INT4', async () => {
      const user = await createUserFixture(Role.USER, 'max-int-overflow');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-OVERFLOW',
        seatsAvailable: MAX_PG_INT4 - 2,
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 3,
      });

      const response = await request(app)
        .post(`/api/bookings/${booking.id}/cancel`)
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('SEAT_CAPACITY_LIMIT_EXCEEDED');

      const dbBooking = await prisma.booking.findUniqueOrThrow({
        where: { id: booking.id },
      });
      const dbEvent = await prisma.event.findUniqueOrThrow({
        where: { id: event.id },
      });
      expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
      expect(dbBooking.cancelledAt).toBeNull();
      expect(dbEvent.seatsAvailable).toBe(MAX_PG_INT4 - 2);
    });
  });

  describe('PostgreSQL transaction rollback verification', () => {
    it('rolls back booking status and cancelledAt in PostgreSQL when seat restoration fails after conditional status update', async () => {
      const user = await createUserFixture(Role.USER, 'rollback-cancel');
      const event = await createEventRecord({
        eventCode: 'EVT-CAN-ROLLBACK',
        ticketPrice: '250.00',
        seatsAvailable: 6,
      });
      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 4,
        unitPrice: '250.00',
        totalPrice: '1000.00',
      });

      let observedUpdateManyResult: { count: number } | null = null;
      const realTransaction = prisma.$transaction.bind(prisma);
      vi.spyOn(prisma, '$transaction').mockImplementation(((
        arg: unknown,
        options?: unknown,
      ) => {
        if (typeof arg !== 'function') {
          return (
            realTransaction as (...params: unknown[]) => Promise<unknown>
          )(arg, options);
        }

        const callback = arg as (
          tx: Prisma.TransactionClient,
        ) => Promise<unknown>;
        return realTransaction(async (tx) => {
          const originalUpdateMany = tx.booking.updateMany.bind(tx.booking);
          tx.booking.updateMany = (async (
            args: Prisma.BookingUpdateManyArgs,
          ) => {
            const result = await originalUpdateMany(args);
            observedUpdateManyResult = result;
            return result;
          }) as typeof tx.booking.updateMany;

          return callback(tx);
        });
      }) as typeof prisma.$transaction);

      const triggerSuffix = event.id.replace(/-/g, '_');
      const fnName = `test_fail_seat_restore_${triggerSuffix}`;
      const triggerName = `trg_fail_seat_restore_${triggerSuffix}`;

      try {
        await prisma.$executeRawUnsafe(`
          CREATE FUNCTION "${fnName}"()
          RETURNS trigger AS $$
          BEGIN
            IF NEW.id = '${event.id}'::uuid THEN
              RAISE EXCEPTION 'test_forced_seat_restoration_failure';
            END IF;
            RETURN NEW;
          END;
          $$ LANGUAGE plpgsql;
        `);
        await prisma.$executeRawUnsafe(`
          CREATE TRIGGER "${triggerName}"
          BEFORE UPDATE ON events
          FOR EACH ROW
          EXECUTE FUNCTION "${fnName}"();
        `);

        const response = await request(app)
          .post(`/api/bookings/${booking.id}/cancel`)
          .set('Authorization', `Bearer ${user.token}`);

        expect(response.status).toBe(500);
        expect(response.body).toEqual({
          success: false,
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred.',
          },
        });
        expect(observedUpdateManyResult).toEqual({ count: 1 });

        const [dbBooking, dbEvent, totalBookings] = await Promise.all([
          prisma.booking.findUniqueOrThrow({ where: { id: booking.id } }),
          prisma.event.findUniqueOrThrow({ where: { id: event.id } }),
          prisma.booking.count({ where: { eventId: event.id } }),
        ]);

        expect(totalBookings).toBe(1);
        expect(dbBooking.status).toBe(BookingStatus.CONFIRMED);
        expect(dbBooking.cancelledAt).toBeNull();
        expect(dbBooking.tickets).toBe(4);
        expect(dbBooking.unitPrice.toFixed(2)).toBe('250.00');
        expect(dbBooking.totalPrice.toFixed(2)).toBe('1000.00');
        expect(dbEvent.seatsAvailable).toBe(6);
      } finally {
        await prisma.$executeRawUnsafe(
          `DROP TRIGGER IF EXISTS "${triggerName}" ON events;`,
        );
        await prisma.$executeRawUnsafe(
          `DROP FUNCTION IF EXISTS "${fnName}"();`,
        );
      }
    });
  });
});
