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
      name: role === Role.ADMIN ? 'Seat Admin' : 'Seat User',
      email: `seats-${role.toLowerCase()}-${emailSuffix}@example.com`,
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
      eventCode: overrides.eventCode ?? 'EVT-SEAT-001',
      name: overrides.name ?? 'Seat Addition Event',
      venue: overrides.venue ?? 'Civic Centre',
      category: overrides.category ?? 'Conference',
      startsAt: overrides.startsAt ?? new Date('2027-07-01T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '500.00'),
      seatsAvailable: overrides.seatsAvailable ?? 100,
      deletedAt: overrides.deletedAt ?? null,
    },
  });
}

async function createBookingRecord(options: {
  userId: string;
  eventId: string;
  tickets: number;
  status: BookingStatus;
}) {
  const unitPrice = new Prisma.Decimal('500.00');
  return prisma.booking.create({
    data: {
      userId: options.userId,
      eventId: options.eventId,
      tickets: options.tickets,
      unitPrice,
      totalPrice: unitPrice.mul(options.tickets),
      status: options.status,
      cancelledAt:
        options.status === BookingStatus.CANCELLED ? new Date() : null,
    },
  });
}

describe('Administrative Seat Addition Endpoint (Phase 4A)', () => {
  beforeAll(async () => {
    await verifyTestDatabaseSafety(prisma);
  });

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await prisma.$disconnect();
  });

  describe('Successful seat additions', () => {
    it('allows an ADMIN to add seats to an upcoming event and preserves existing confirmed and cancelled bookings', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-success-adm');
      const customer = await createUserFixture(Role.USER, 'add-success-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-OK',
        seatsAvailable: 100,
      });

      const confirmedBooking = await createBookingRecord({
        userId: customer.id,
        eventId: event.id,
        tickets: 3,
        status: BookingStatus.CONFIRMED,
      });
      const cancelledBooking = await createBookingRecord({
        userId: customer.id,
        eventId: event.id,
        tickets: 2,
        status: BookingStatus.CANCELLED,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 50 });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Seats added successfully.',
        data: {
          eventId: event.id,
          seatsAdded: 50,
          seatsAvailable: 150,
        },
      });

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(150);

      const persistedConfirmed = await prisma.booking.findUnique({
        where: { id: confirmedBooking.id },
      });
      const persistedCancelled = await prisma.booking.findUnique({
        where: { id: cancelledBooking.id },
      });
      expect(persistedConfirmed).toMatchObject({
        id: confirmedBooking.id,
        tickets: 3,
        status: BookingStatus.CONFIRMED,
      });
      expect(persistedCancelled).toMatchObject({
        id: cancelledBooking.id,
        tickets: 2,
        status: BookingStatus.CANCELLED,
      });
    });

    it('allows an ADMIN to add seats to a sold-out upcoming event', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-sold-out-adm');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-SOLDOUT',
        seatsAvailable: 0,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 25 });

      expect(response.status).toBe(200);
      expect(response.body.data).toEqual({
        eventId: event.id,
        seatsAdded: 25,
        seatsAvailable: 25,
      });

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(25);
    });
  });

  describe('Authorization and request validation', () => {
    it('returns 401 UNAUTHORIZED for unauthenticated requests and 403 FORBIDDEN for regular users', async () => {
      const user = await createUserFixture(Role.USER, 'add-forbidden-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-AUTH',
        seatsAvailable: 40,
      });

      const unauthRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .send({ seats: 10 });
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

      const userRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ seats: 10 });
      expect(userRes.status).toBe(403);
      expect(userRes.body.error.code).toBe('FORBIDDEN');

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(40);
    });

    it('returns 400 VALIDATION_ERROR for invalid UUIDs and invalid seat quantities without modifying inventory', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-validation-adm');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-VAL',
        seatsAvailable: 60,
      });

      const badUuidRes = await request(app)
        .post('/api/events/invalid-uuid/add-seats')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 10 });
      expect(badUuidRes.status).toBe(400);
      expect(badUuidRes.body.error.code).toBe('VALIDATION_ERROR');

      const invalidPayloads: unknown[] = [
        {},
        { seats: 0 },
        { seats: -10 },
        { seats: 2.5 },
        { seats: '50' },
        { seats: null },
        { seats: true },
        { seats: false },
        { seats: [50] },
        { seats: { count: 50 } },
        { seats: MAX_PG_INT4 + 1 },
        { seats: 10, extra: 'unsupported' },
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app)
          .post(`/api/events/${event.id}/add-seats`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send(payload as Record<string, unknown>);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(60);
    });

    it('continues to reject direct seatsAvailable modification on PUT /api/events/:id', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'put-seats-blocked');
      const event = await createEventRecord({
        eventCode: 'EVT-PUT-SEATS',
        seatsAvailable: 60,
      });

      const res = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seatsAvailable: 120 });

      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(60);
    });
  });

  describe('Event eligibility and capacity limits', () => {
    it('returns 404 EVENT_NOT_FOUND for nonexistent or soft-deleted events', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-not-found-adm');
      const deletedEvent = await createEventRecord({
        eventCode: 'EVT-ADD-DELETED',
        deletedAt: new Date('2026-12-01T10:00:00.000Z'),
        seatsAvailable: 20,
      });

      const missingRes = await request(app)
        .post('/api/events/00000000-0000-4000-8000-000000000000/add-seats')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 10 });
      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const deletedRes = await request(app)
        .post(`/api/events/${deletedEvent.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 10 });
      expect(deletedRes.status).toBe(404);
      expect(deletedRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const dbDeleted = await prisma.event.findUnique({
        where: { id: deletedEvent.id },
      });
      expect(dbDeleted?.seatsAvailable).toBe(20);
    });

    it('rejects past events and events starting at the exact current instant with 409 EVENT_ALREADY_STARTED', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'add-started-adm');

      const pastEvent = await createEventRecord({
        eventCode: 'EVT-ADD-PAST',
        startsAt: new Date('2026-12-12T11:59:59.000Z'),
        seatsAvailable: 30,
      });
      const exactStartEvent = await createEventRecord({
        eventCode: 'EVT-ADD-EXACT-NOW',
        startsAt: new Date('2026-12-12T12:00:00.000Z'),
        seatsAvailable: 30,
      });

      const pastRes = await request(app)
        .post(`/api/events/${pastEvent.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 10 });
      expect(pastRes.status).toBe(409);
      expect(pastRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const exactRes = await request(app)
        .post(`/api/events/${exactStartEvent.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 10 });
      expect(exactRes.status).toBe(409);
      expect(exactRes.body.error.code).toBe('EVENT_ALREADY_STARTED');

      const dbPast = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      const dbExact = await prisma.event.findUnique({
        where: { id: exactStartEvent.id },
      });
      expect(dbPast?.seatsAvailable).toBe(30);
      expect(dbExact?.seatsAvailable).toBe(30);
    });

    it('rejects seat additions when resulting availability exceeds PostgreSQL integer limit with 409 SEAT_CAPACITY_LIMIT_EXCEEDED', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-int-overflow');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-MAX-INT',
        seatsAvailable: MAX_PG_INT4 - 5,
      });

      const response = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 6 });

      expect(response.status).toBe(409);
      expect(response.body.error.code).toBe('SEAT_CAPACITY_LIMIT_EXCEEDED');

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent?.seatsAvailable).toBe(MAX_PG_INT4 - 5);
    });

    it('rejects seat additions when available + confirmed tickets + added seats exceeds MAX_PG_INT4, while excluding CANCELLED bookings', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'add-cap-adm');
      const customer = await createUserFixture(Role.USER, 'add-cap-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-ADD-CAP-LIMIT',
        seatsAvailable: MAX_PG_INT4 - 50,
      });

      await createBookingRecord({
        userId: customer.id,
        eventId: event.id,
        tickets: 30,
        status: BookingStatus.CONFIRMED,
      });
      await createBookingRecord({
        userId: customer.id,
        eventId: event.id,
        tickets: 100,
        status: BookingStatus.CANCELLED,
      });

      // MAX_PG_INT4 - 50 + 30 (confirmed) + 21 = MAX_PG_INT4 + 1 -> rejected
      const overflowRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 21 });

      expect(overflowRes.status).toBe(409);
      expect(overflowRes.body.error.code).toBe('SEAT_CAPACITY_LIMIT_EXCEEDED');

      const unchangedEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(unchangedEvent?.seatsAvailable).toBe(MAX_PG_INT4 - 50);

      // MAX_PG_INT4 - 50 + 30 (confirmed) + 20 = MAX_PG_INT4 (cancelled 100 excluded) -> allowed
      const exactLimitRes = await request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 20 });

      expect(exactLimitRes.status).toBe(200);
      expect(exactLimitRes.body.data.seatsAvailable).toBe(MAX_PG_INT4 - 30);
    });
  });
});
