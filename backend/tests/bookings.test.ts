import { BookingStatus, Prisma, PrismaClient, Role } from '@prisma/client';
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
import * as eventLockModule from '../src/lib/event-lock';
import { prisma } from '../src/lib/prisma';
import { signAccessToken } from '../src/utils/jwt';
import { cleanTestDatabase } from './helpers/test-db';

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_PG_INT4 = 2_147_483_647;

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
      name: role === Role.ADMIN ? 'Booking Admin' : 'Booking User',
      email: `booking-${role.toLowerCase()}-${emailSuffix}@example.com`,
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
      eventCode: overrides.eventCode ?? 'EVT-BOOK-001',
      name: overrides.name ?? 'Booking Test Concert',
      venue: overrides.venue ?? 'Main Auditorium',
      category: overrides.category ?? 'Concert',
      startsAt: overrides.startsAt ?? new Date('2027-06-15T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '999.50'),
      seatsAvailable: overrides.seatsAvailable ?? 150,
      deletedAt: overrides.deletedAt ?? null,
    },
  });
}

describe('Ticket Booking Endpoint (Phase 4A)', () => {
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

  describe('Successful bookings', () => {
    it('allows a regular USER to book tickets, persists one CONFIRMED booking, and decrements seatsAvailable', async () => {
      const user = await createUserFixture(Role.USER, 'user-success');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-USER',
        ticketPrice: '999.50',
        seatsAvailable: 150,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        success: true,
        message: 'Booking confirmed successfully.',
        data: {
          booking: {
            id: expect.stringMatching(UUID_REGEX),
            userId: user.id,
            eventId: event.id,
            tickets: 2,
            unitPrice: '999.50',
            totalPrice: '1999.00',
            status: BookingStatus.CONFIRMED,
            bookedAt: expect.stringMatching(
              /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
            ),
            cancelledAt: null,
          },
          seatsAvailable: 148,
        },
      });

      const persistedBookings = await prisma.booking.findMany({
        where: { eventId: event.id },
      });
      expect(persistedBookings).toHaveLength(1);
      expect(persistedBookings[0]).toMatchObject({
        id: response.body.data.booking.id,
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        status: BookingStatus.CONFIRMED,
        cancelledAt: null,
      });
      expect(persistedBookings[0].unitPrice.toFixed(2)).toBe('999.50');
      expect(persistedBookings[0].totalPrice.toFixed(2)).toBe('1999.00');
      expect(persistedBookings[0].bookedAt).toBeInstanceOf(Date);

      const persistedEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(persistedEvent?.seatsAvailable).toBe(148);
    });

    it('allows an ADMIN user to book tickets under their own authenticated userId', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'admin-success');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-ADMIN',
        ticketPrice: '250.00',
        seatsAvailable: 20,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ tickets: 3 });

      expect(response.status).toBe(201);
      expect(response.body.data.booking.userId).toBe(admin.id);
      expect(response.body.data.booking.totalPrice).toBe('750.00');
      expect(response.body.data.seatsAvailable).toBe(17);

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(17);
    });

    it('allows booking exactly all remaining seats so seatsAvailable becomes zero', async () => {
      const user = await createUserFixture(Role.USER, 'exact-remaining');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-EXACT',
        ticketPrice: '150.00',
        seatsAvailable: 5,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 5 });

      expect(response.status).toBe(201);
      expect(response.body.data.seatsAvailable).toBe(0);
      expect(response.body.data.booking.tickets).toBe(5);
      expect(response.body.data.booking.totalPrice).toBe('750.00');

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(0);
    });

    it('allows booking a free event and persists 0.00 unitPrice and totalPrice', async () => {
      const user = await createUserFixture(Role.USER, 'free-event');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-FREE',
        ticketPrice: '0.00',
        seatsAvailable: 30,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 4 });

      expect(response.status).toBe(201);
      expect(response.body.data.booking.unitPrice).toBe('0.00');
      expect(response.body.data.booking.totalPrice).toBe('0.00');
      expect(response.body.data.seatsAvailable).toBe(26);

      const dbBooking = await prisma.booking.findUnique({
        where: { id: response.body.data.booking.id },
      });
      expect(dbBooking?.unitPrice.toFixed(2)).toBe('0.00');
      expect(dbBooking?.totalPrice.toFixed(2)).toBe('0.00');
    });

    it('uses exact Decimal multiplication without IEEE-754 floating-point drift', async () => {
      const user = await createUserFixture(Role.USER, 'decimal-precision');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-DEC',
        ticketPrice: '19.99',
        seatsAvailable: 50,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 3 });

      expect(response.status).toBe(201);
      expect(response.body.data.booking.unitPrice).toBe('19.99');
      expect(response.body.data.booking.totalPrice).toBe('59.97');
    });

    it('permits multiple independent bookings by the same user for the same event', async () => {
      const user = await createUserFixture(Role.USER, 'multi-booking');
      const event = await createEventRecord({
        eventCode: 'EVT-BOOK-MULTI',
        ticketPrice: '120.00',
        seatsAvailable: 10,
      });

      const firstRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });

      const secondRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 3 });

      expect(firstRes.status).toBe(201);
      expect(secondRes.status).toBe(201);
      expect(firstRes.body.data.booking.id).not.toBe(
        secondRes.body.data.booking.id,
      );
      expect(firstRes.body.data.seatsAvailable).toBe(8);
      expect(secondRes.body.data.seatsAvailable).toBe(5);

      const bookings = await prisma.booking.findMany({
        where: { userId: user.id, eventId: event.id },
      });
      expect(bookings).toHaveLength(2);

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(5);
    });

    it('preserves existing booking price snapshots after an administrator updates the event ticketPrice', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'price-snapshot-adm');
      const user = await createUserFixture(Role.USER, 'price-snapshot-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-PRICE-SNAP',
        ticketPrice: '500.00',
        seatsAvailable: 20,
      });

      const initialBookingRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });

      expect(initialBookingRes.status).toBe(201);
      expect(initialBookingRes.body.data.booking.unitPrice).toBe('500.00');
      expect(initialBookingRes.body.data.booking.totalPrice).toBe('1000.00');

      const updateRes = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ ticketPrice: 750.0 });
      expect(updateRes.status).toBe(200);

      const laterBookingRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });

      expect(laterBookingRes.status).toBe(201);
      expect(laterBookingRes.body.data.booking.unitPrice).toBe('750.00');
      expect(laterBookingRes.body.data.booking.totalPrice).toBe('1500.00');

      const initialDbBooking = await prisma.booking.findUnique({
        where: { id: initialBookingRes.body.data.booking.id },
      });
      expect(initialDbBooking?.unitPrice.toFixed(2)).toBe('500.00');
      expect(initialDbBooking?.totalPrice.toFixed(2)).toBe('1000.00');
    });
  });

  describe('Input validation, authorization, and monetary limits', () => {
    it('returns 401 UNAUTHORIZED when authentication is missing', async () => {
      const event = await createEventRecord({ eventCode: 'EVT-BOOK-UNAUTH' });

      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .send({ tickets: 1 });

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
      expect(await prisma.booking.count()).toBe(0);
    });

    it('returns 400 VALIDATION_ERROR for an invalid event UUID', async () => {
      const user = await createUserFixture(Role.USER, 'bad-uuid');

      const response = await request(app)
        .post('/api/events/not-a-valid-uuid/book')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 1 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('VALIDATION_ERROR');
      expect(await prisma.booking.count()).toBe(0);
    });

    it('rejects missing, zero, negative, fractional, string, null, boolean, array, object, and overflow ticket payloads without modifying DB', async () => {
      const user = await createUserFixture(Role.USER, 'invalid-tickets');
      const event = await createEventRecord({
        eventCode: 'EVT-INVALID-TICKETS',
        seatsAvailable: 50,
      });

      const invalidPayloads: unknown[] = [
        {},
        { tickets: 0 },
        { tickets: -2 },
        { tickets: 1.5 },
        { tickets: '2' },
        { tickets: null },
        { tickets: true },
        { tickets: false },
        { tickets: [2] },
        { tickets: { count: 2 } },
        { tickets: MAX_PG_INT4 + 1 },
        { tickets: 2, unsupportedField: 'nope' },
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${user.token}`)
          .send(payload as Record<string, unknown>);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(50);
      expect(await prisma.booking.count()).toBe(0);
    });

    it('rejects client attempts to override ownership, price, status, timestamps, or seat counts', async () => {
      const attacker = await createUserFixture(Role.USER, 'override-attacker');
      const victim = await createUserFixture(Role.USER, 'override-victim');
      const event = await createEventRecord({
        eventCode: 'EVT-OVERRIDE',
        seatsAvailable: 25,
      });

      const overridePayloads: Array<Record<string, unknown>> = [
        { tickets: 1, userId: victim.id },
        { tickets: 1, eventId: event.id },
        { tickets: 1, unitPrice: '0.00' },
        { tickets: 1, totalPrice: '0.00' },
        { tickets: 1, status: 'CANCELLED' },
        { tickets: 1, bookedAt: '2026-01-01T00:00:00.000Z' },
        { tickets: 1, cancelledAt: '2026-01-01T00:00:00.000Z' },
        { tickets: 1, seatsAvailable: 999 },
      ];

      for (const payload of overridePayloads) {
        const res = await request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${attacker.token}`)
          .send(payload);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(25);
      expect(await prisma.booking.count()).toBe(0);
    });

    it('rejects requests whose calculated totalPrice exceeds Decimal(18, 2) with 400 BOOKING_TOTAL_LIMIT_EXCEEDED without modifying inventory', async () => {
      const user = await createUserFixture(Role.USER, 'total-limit');
      const event = await createEventRecord({
        eventCode: 'EVT-TOTAL-LIMIT',
        ticketPrice: '99999999.99',
        seatsAvailable: 200_000_000,
      });

      // 99,999,999.99 * 100,000,001 = 10,000,000,098,999,999.99 > 9,999,999,999,999,999.99
      const response = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 100_000_001 });

      expect(response.status).toBe(400);
      expect(response.body.error.code).toBe('BOOKING_TOTAL_LIMIT_EXCEEDED');

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(200_000_000);
      expect(await prisma.booking.count()).toBe(0);
    });
  });

  describe('Event eligibility and inventory checks', () => {
    it('returns 404 EVENT_NOT_FOUND for nonexistent or soft-deleted events', async () => {
      const user = await createUserFixture(Role.USER, 'missing-or-deleted');
      const deletedEvent = await createEventRecord({
        eventCode: 'EVT-BOOK-DELETED',
        deletedAt: new Date('2026-12-01T10:00:00.000Z'),
        seatsAvailable: 50,
      });

      const missingRes = await request(app)
        .post('/api/events/00000000-0000-4000-8000-000000000000/book')
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 1 });

      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const deletedRes = await request(app)
        .post(`/api/events/${deletedEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 1 });

      expect(deletedRes.status).toBe(404);
      expect(deletedRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const dbDeleted = await prisma.event.findUnique({
        where: { id: deletedEvent.id },
      });
      expect(dbDeleted?.seatsAvailable).toBe(50);
      expect(await prisma.booking.count()).toBe(0);
    });

    it('rejects past events and events starting at the exact current instant with 409 EVENT_ALREADY_STARTED, while allowing later same-day events', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'time-eligibility');

      const pastEvent = await createEventRecord({
        eventCode: 'EVT-BOOK-PAST',
        startsAt: new Date('2026-12-12T11:59:59.000Z'),
        seatsAvailable: 40,
      });
      const exactStartEvent = await createEventRecord({
        eventCode: 'EVT-BOOK-EXACT-NOW',
        startsAt: new Date('2026-12-12T12:00:00.000Z'),
        seatsAvailable: 40,
      });
      const laterTodayEvent = await createEventRecord({
        eventCode: 'EVT-BOOK-LATER-TODAY',
        startsAt: new Date('2026-12-12T18:00:00.000Z'),
        seatsAvailable: 40,
      });

      const pastRes = await request(app)
        .post(`/api/events/${pastEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });
      expect(pastRes.status).toBe(409);
      expect(pastRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const exactRes = await request(app)
        .post(`/api/events/${exactStartEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });
      expect(exactRes.status).toBe(409);
      expect(exactRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const laterTodayRes = await request(app)
        .post(`/api/events/${laterTodayEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 });
      expect(laterTodayRes.status).toBe(201);
      expect(laterTodayRes.body.data.seatsAvailable).toBe(38);

      const dbPast = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      const dbExact = await prisma.event.findUnique({
        where: { id: exactStartEvent.id },
      });
      expect(dbPast?.seatsAvailable).toBe(40);
      expect(dbExact?.seatsAvailable).toBe(40);
      expect(
        await prisma.booking.count({
          where: { eventId: { in: [pastEvent.id, exactStartEvent.id] } },
        }),
      ).toBe(0);
    });

    it('rejects sold-out events and requests exceeding seatsAvailable with 409 INSUFFICIENT_SEATS and keeps availability non-negative and unchanged', async () => {
      const user = await createUserFixture(Role.USER, 'insufficient-seats');
      const soldOutEvent = await createEventRecord({
        eventCode: 'EVT-SOLD-OUT',
        seatsAvailable: 0,
      });
      const limitedEvent = await createEventRecord({
        eventCode: 'EVT-LIMITED',
        seatsAvailable: 3,
      });

      const soldOutRes = await request(app)
        .post(`/api/events/${soldOutEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 1 });

      expect(soldOutRes.status).toBe(409);
      expect(soldOutRes.body.error.code).toBe('INSUFFICIENT_SEATS');
      expect(soldOutRes.body.error.message).toMatch(/0|sold out/i);

      const overRequestRes = await request(app)
        .post(`/api/events/${limitedEvent.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 4 });

      expect(overRequestRes.status).toBe(409);
      expect(overRequestRes.body.error.code).toBe('INSUFFICIENT_SEATS');
      expect(overRequestRes.body.error.message).toContain('3');

      const dbSoldOut = await prisma.event.findUnique({
        where: { id: soldOutEvent.id },
      });
      const dbLimited = await prisma.event.findUnique({
        where: { id: limitedEvent.id },
      });
      expect(dbSoldOut?.seatsAvailable).toBe(0);
      expect(dbLimited?.seatsAvailable).toBe(3);
      expect(await prisma.booking.count()).toBe(0);
    });
  });

  describe('PostgreSQL transaction rollback verification', () => {
    it('rolls back the seat decrement inside PostgreSQL when booking persistence fails after updateMany succeeds', async () => {
      const user = await createUserFixture(Role.USER, 'rollback-user');
      const event = await createEventRecord({
        eventCode: 'EVT-ROLLBACK',
        seatsAvailable: 10,
      });

      let signalLockWaitStarted!: () => void;
      const lockWaitStarted = new Promise<void>((resolve) => {
        signalLockWaitStarted = resolve;
      });

      let signalReleaseHolder!: () => void;
      const releaseHolder = new Promise<void>((resolve) => {
        signalReleaseHolder = resolve;
      });

      let signalHolderReady!: () => void;
      const holderReady = new Promise<void>((resolve) => {
        signalHolderReady = resolve;
      });

      const realLockFn = eventLockModule.lockEventRowForUpdate;
      vi.spyOn(eventLockModule, 'lockEventRowForUpdate').mockImplementation(
        async (tx, eventId) => {
          signalLockWaitStarted();
          return realLockFn(tx, eventId);
        },
      );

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
          const originalUpdateMany = tx.event.updateMany.bind(tx.event);
          tx.event.updateMany = (async (args: Prisma.EventUpdateManyArgs) => {
            const result = await originalUpdateMany(args);
            observedUpdateManyResult = result;
            return result;
          }) as typeof tx.event.updateMany;

          return callback(tx);
        });
      }) as typeof prisma.$transaction);

      const lockHolderClient = new PrismaClient();
      const safetyTimeout = setTimeout(() => {
        signalReleaseHolder();
      }, 5000);

      try {
        // Hold FOR UPDATE lock on the event row so the booking transaction pauses right at lock acquisition
        // after `authenticate` has already verified the user exists.
        const holderTxPromise = lockHolderClient.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE`;
          signalHolderReady();
          await releaseHolder;
        });

        await holderReady;

        const bookingRequestPromise = request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${user.token}`)
          .send({ tickets: 3 });

        await Promise.race([
          lockWaitStarted,
          bookingRequestPromise.then((earlyRes) => {
            throw new Error(
              `Expected booking request to wait on event lock, but it finished early with HTTP ${earlyRes.status}`,
            );
          }),
        ]);
        // Brief pause so the booking transaction executes SELECT ... FOR UPDATE and blocks on PostgreSQL.
        await new Promise((resolve) => setTimeout(resolve, 50));

        // Delete the user while the booking transaction is waiting for the event lock;
        // once the lock is released, tx.event.updateMany succeeds, then tx.booking.create hits real FK P2003.
        await prisma.user.delete({ where: { id: user.id } });

        signalReleaseHolder();
        await holderTxPromise;

        const response = await bookingRequestPromise;

        expect(response.status).toBe(500);
        expect(response.body).toEqual({
          success: false,
          error: {
            code: 'INTERNAL_SERVER_ERROR',
            message: 'An unexpected error occurred.',
          },
        });
        expect(observedUpdateManyResult).toEqual({ count: 1 });

        const dbEvent = await prisma.event.findUnique({
          where: { id: event.id },
        });
        expect(dbEvent?.seatsAvailable).toBe(10);
        expect(await prisma.booking.count()).toBe(0);
      } finally {
        clearTimeout(safetyTimeout);
        signalReleaseHolder();
        await lockHolderClient.$disconnect();
      }
    });
  });
});
