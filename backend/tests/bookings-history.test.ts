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
      name: role === Role.ADMIN ? 'History Admin' : 'History User',
      email: `history-${role.toLowerCase()}-${emailSuffix}@example.com`,
      passwordHash: '$2b$10$sensitivehashvaluethatmustneverleak123456789012',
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
      eventCode: overrides.eventCode ?? 'EVT-HIST-001',
      name: overrides.name ?? 'History Test Event',
      venue: overrides.venue ?? 'Main Arena',
      category: overrides.category ?? 'Concert',
      startsAt: overrides.startsAt ?? new Date('2027-07-01T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '999.50'),
      seatsAvailable: overrides.seatsAvailable ?? 50,
      deletedAt: overrides.deletedAt ?? null,
    },
  });
}

async function createBookingRecord(input: {
  id?: string;
  userId: string;
  eventId: string;
  tickets: number;
  unitPrice: string;
  totalPrice: string;
  status?: BookingStatus;
  bookedAt?: Date;
  cancelledAt?: Date | null;
}) {
  return prisma.booking.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      userId: input.userId,
      eventId: input.eventId,
      tickets: input.tickets,
      unitPrice: new Prisma.Decimal(input.unitPrice),
      totalPrice: new Prisma.Decimal(input.totalPrice),
      status: input.status ?? BookingStatus.CONFIRMED,
      bookedAt: input.bookedAt ?? new Date('2026-12-12T10:00:00.000Z'),
      cancelledAt: input.cancelledAt ?? null,
    },
  });
}

describe('Authenticated Booking History Endpoint (GET /api/bookings/me)', () => {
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

  describe('Authentication and ownership isolation', () => {
    it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const response = await request(app).get('/api/bookings/me');

      expect(response.status).toBe(401);
      expect(response.body.success).toBe(false);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('rejects unsupported query parameters and ownership override attempts with 400 VALIDATION_ERROR', async () => {
      const user = await createUserFixture(Role.USER, 'query-override');
      const otherUser = await createUserFixture(Role.USER, 'query-other');

      const responses = await Promise.all([
        request(app)
          .get(`/api/bookings/me?userId=${otherUser.id}`)
          .set('Authorization', `Bearer ${user.token}`),
        request(app)
          .get('/api/bookings/me?includeAll=true')
          .set('Authorization', `Bearer ${user.token}`),
        request(app)
          .get('/api/bookings/me?page=1')
          .set('Authorization', `Bearer ${user.token}`),
      ]);

      for (const res of responses) {
        expect(res.status).toBe(400);
        expect(res.body.success).toBe(false);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('returns only the authenticated regular user bookings and excludes other users bookings', async () => {
      const user = await createUserFixture(Role.USER, 'owner');
      const otherUser = await createUserFixture(Role.USER, 'stranger');
      const event = await createEventRecord({ eventCode: 'EVT-HIST-OWN' });

      const userBooking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPrice: '999.50',
        totalPrice: '1999.00',
        bookedAt: new Date('2026-12-12T10:00:00.000Z'),
      });
      await createBookingRecord({
        userId: otherUser.id,
        eventId: event.id,
        tickets: 4,
        unitPrice: '999.50',
        totalPrice: '3998.00',
        bookedAt: new Date('2026-12-12T11:00:00.000Z'),
      });

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body.success).toBe(true);
      expect(response.body.data.total).toBe(1);
      expect(response.body.data.bookings).toHaveLength(1);
      expect(response.body.data.bookings[0].id).toBe(userBooking.id);
      expect(response.body.data.bookings[0].userId).toBe(user.id);
    });

    it('returns only the administrator own bookings and never exposes another user bookings', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'admin-owner');
      const regularUser = await createUserFixture(Role.USER, 'admin-other');
      const event = await createEventRecord({ eventCode: 'EVT-HIST-ADM' });

      const adminBooking = await createBookingRecord({
        userId: admin.id,
        eventId: event.id,
        tickets: 1,
        unitPrice: '500.00',
        totalPrice: '500.00',
      });
      await createBookingRecord({
        userId: regularUser.id,
        eventId: event.id,
        tickets: 3,
        unitPrice: '500.00',
        totalPrice: '1500.00',
      });

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${admin.token}`);

      expect(response.status).toBe(200);
      expect(response.body.data.total).toBe(1);
      expect(response.body.data.bookings).toHaveLength(1);
      expect(response.body.data.bookings[0].id).toBe(adminBooking.id);
      expect(response.body.data.bookings[0].userId).toBe(admin.id);
    });
  });

  describe('Historical inclusion, snapshots, and cancellation eligibility', () => {
    it('includes upcoming confirmed, past confirmed, upcoming cancelled, past cancelled, and soft-deleted event bookings with accurate canCancel flags', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });

      const user = await createUserFixture(Role.USER, 'all-states');

      const upcomingEvent = await createEventRecord({
        eventCode: 'EVT-HIST-UP',
        name: 'Upcoming Concert',
        venue: 'Ahmedabad',
        category: 'Concert',
        startsAt: new Date('2027-02-20T12:30:00.000Z'),
        ticketPrice: '999.50',
      });
      const exactStartEvent = await createEventRecord({
        eventCode: 'EVT-HIST-EXACT',
        startsAt: new Date('2026-12-12T12:00:00.000Z'),
        ticketPrice: '200.00',
      });
      const pastEvent = await createEventRecord({
        eventCode: 'EVT-HIST-PAST',
        startsAt: new Date('2026-12-10T18:00:00.000Z'),
        ticketPrice: '300.00',
      });
      const deletedUpcomingEvent = await createEventRecord({
        eventCode: 'EVT-HIST-DEL',
        startsAt: new Date('2027-03-01T18:00:00.000Z'),
        ticketPrice: '400.00',
        deletedAt: new Date('2026-12-12T09:00:00.000Z'),
      });

      const upcomingConfirmed = await createBookingRecord({
        userId: user.id,
        eventId: upcomingEvent.id,
        tickets: 2,
        unitPrice: '999.50',
        totalPrice: '1999.00',
        status: BookingStatus.CONFIRMED,
        bookedAt: new Date('2026-12-12T11:00:00.000Z'),
      });
      const exactStartConfirmed = await createBookingRecord({
        userId: user.id,
        eventId: exactStartEvent.id,
        tickets: 1,
        unitPrice: '200.00',
        totalPrice: '200.00',
        status: BookingStatus.CONFIRMED,
        bookedAt: new Date('2026-12-12T10:30:00.000Z'),
      });
      const pastConfirmed = await createBookingRecord({
        userId: user.id,
        eventId: pastEvent.id,
        tickets: 3,
        unitPrice: '300.00',
        totalPrice: '900.00',
        status: BookingStatus.CONFIRMED,
        bookedAt: new Date('2026-12-09T10:00:00.000Z'),
      });
      const upcomingCancelled = await createBookingRecord({
        userId: user.id,
        eventId: upcomingEvent.id,
        tickets: 1,
        unitPrice: '0.00',
        totalPrice: '0.00',
        status: BookingStatus.CANCELLED,
        bookedAt: new Date('2026-12-12T08:00:00.000Z'),
        cancelledAt: new Date('2026-12-12T09:30:00.000Z'),
      });
      const pastCancelled = await createBookingRecord({
        userId: user.id,
        eventId: pastEvent.id,
        tickets: 2,
        unitPrice: '300.00',
        totalPrice: '600.00',
        status: BookingStatus.CANCELLED,
        bookedAt: new Date('2026-12-08T10:00:00.000Z'),
        cancelledAt: new Date('2026-12-08T12:00:00.000Z'),
      });
      const deletedEventBooking = await createBookingRecord({
        userId: user.id,
        eventId: deletedUpcomingEvent.id,
        tickets: 4,
        unitPrice: '400.00',
        totalPrice: '1600.00',
        status: BookingStatus.CONFIRMED,
        bookedAt: new Date('2026-12-11T10:00:00.000Z'),
      });

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body.data.total).toBe(6);
      expect(response.body.data.bookings).toHaveLength(6);

      const byId = new Map<string, Record<string, unknown>>(
        response.body.data.bookings.map((b: Record<string, unknown>) => [
          b.id as string,
          b,
        ]),
      );

      expect(byId.get(upcomingConfirmed.id)?.canCancel).toBe(true);
      expect(byId.get(exactStartConfirmed.id)?.canCancel).toBe(false);
      expect(byId.get(pastConfirmed.id)?.canCancel).toBe(false);
      expect(byId.get(upcomingCancelled.id)?.canCancel).toBe(false);
      expect(byId.get(pastCancelled.id)?.canCancel).toBe(false);
      expect(byId.get(deletedEventBooking.id)?.canCancel).toBe(false);

      expect(byId.get(deletedEventBooking.id)?.event).toEqual({
        id: deletedUpcomingEvent.id,
        eventCode: 'EVT-HIST-DEL',
        name: 'History Test Event',
        venue: 'Main Arena',
        category: 'Concert',
        startsAt: '2027-03-01T18:00:00.000Z',
        deletedAt: '2026-12-12T09:00:00.000Z',
      });
    });

    it('preserves historical booking price snapshots and quantities after admin updates event ticketPrice', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'price-adm');
      const user = await createUserFixture(Role.USER, 'price-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-HIST-PRICE',
        ticketPrice: '450.25',
        seatsAvailable: 20,
      });

      const bookRes = await request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 3 });
      expect(bookRes.status).toBe(201);

      const updateRes = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ ticketPrice: 1200.0 });
      expect(updateRes.status).toBe(200);

      const historyRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(historyRes.status).toBe(200);
      expect(historyRes.body.data.bookings).toHaveLength(1);
      expect(historyRes.body.data.bookings[0]).toMatchObject({
        id: bookRes.body.data.booking.id,
        tickets: 3,
        unitPrice: '450.25',
        totalPrice: '1350.75',
      });
    });

    it('reflects the current startsAt on a rescheduled event when computing canCancel', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });

      const admin = await createUserFixture(Role.ADMIN, 'resched-adm');
      const user = await createUserFixture(Role.USER, 'resched-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-HIST-RESCHED',
        startsAt: new Date('2026-12-10T18:00:00.000Z'),
      });

      const booking = await createBookingRecord({
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPrice: '100.00',
        totalPrice: '200.00',
        status: BookingStatus.CONFIRMED,
      });

      const beforeRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(beforeRes.status).toBe(200);
      expect(beforeRes.body.data.bookings[0].canCancel).toBe(false);

      // Reschedule past event into the future using existing admin update endpoint
      const updateRes = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2027-01-15T18:00:00.000Z' });
      expect(updateRes.status).toBe(200);

      const afterRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);
      expect(afterRes.status).toBe(200);
      expect(afterRes.body.data.bookings[0].id).toBe(booking.id);
      expect(afterRes.body.data.bookings[0].canCancel).toBe(true);
      expect(afterRes.body.data.bookings[0].event.startsAt).toBe(
        '2027-01-15T18:00:00.000Z',
      );
    });
  });

  describe('Response format, ordering, serialization, and privacy', () => {
    it('returns HTTP 200 with empty bookings array and total 0 when user has no bookings', async () => {
      const user = await createUserFixture(Role.USER, 'empty');

      const response = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: expect.any(String),
        data: {
          bookings: [],
          total: 0,
        },
      });
    });

    it('sorts newest-first by bookedAt descending with deterministic secondary ordering and safe serialization', async () => {
      const user = await createUserFixture(Role.USER, 'ordering');
      const event = await createEventRecord({
        eventCode: 'EVT-HIST-ORD',
        name: 'Indie Music Festival',
        venue: 'Ahmedabad',
        category: 'Concert',
        startsAt: new Date('2027-02-20T12:30:00.000Z'),
      });

      const oldest = await createBookingRecord({
        id: '00000000-0000-4000-8000-000000000003',
        userId: user.id,
        eventId: event.id,
        tickets: 1,
        unitPrice: '500.00',
        totalPrice: '500.00',
        bookedAt: new Date('2026-12-10T10:00:00.000Z'),
      });
      const tieLowId = await createBookingRecord({
        id: '00000000-0000-4000-8000-000000000001',
        userId: user.id,
        eventId: event.id,
        tickets: 2,
        unitPrice: '500.00',
        totalPrice: '1000.00',
        bookedAt: new Date('2026-12-11T10:00:00.000Z'),
      });
      const tieHighId = await createBookingRecord({
        id: '00000000-0000-4000-8000-000000000002',
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPrice: '500.00',
        totalPrice: '1500.00',
        bookedAt: new Date('2026-12-11T10:00:00.000Z'),
      });
      const newest = await createBookingRecord({
        id: '00000000-0000-4000-8000-000000000004',
        userId: user.id,
        eventId: event.id,
        tickets: 4,
        unitPrice: '999.50',
        totalPrice: '3998.00',
        bookedAt: new Date('2026-12-12T10:00:00.000Z'),
      });

      const firstRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);
      const secondRes = await request(app)
        .get('/api/bookings/me')
        .set('Authorization', `Bearer ${user.token}`);

      expect(firstRes.status).toBe(200);
      expect(secondRes.status).toBe(200);

      const firstIds = firstRes.body.data.bookings.map(
        (b: { id: string }) => b.id,
      );
      const secondIds = secondRes.body.data.bookings.map(
        (b: { id: string }) => b.id,
      );

      expect(firstIds[0]).toBe(newest.id);
      expect(firstIds[firstIds.length - 1]).toBe(oldest.id);
      expect(firstIds.slice(1, 3)).toEqual(
        expect.arrayContaining([tieLowId.id, tieHighId.id]),
      );
      expect(firstIds).toEqual(secondIds);

      const serialized = firstRes.body.data.bookings[0];
      expect(Object.keys(serialized).sort()).toEqual([
        'bookedAt',
        'canCancel',
        'cancelledAt',
        'event',
        'eventId',
        'id',
        'status',
        'tickets',
        'totalPrice',
        'unitPrice',
        'userId',
      ]);
      expect(Object.keys(serialized.event).sort()).toEqual([
        'category',
        'deletedAt',
        'eventCode',
        'id',
        'name',
        'startsAt',
        'venue',
      ]);
      expect(serialized.unitPrice).toBe('999.50');
      expect(serialized.totalPrice).toBe('3998.00');
      expect(serialized.bookedAt).toMatch(ISO_UTC_REGEX);
      expect(serialized.event.startsAt).toMatch(ISO_UTC_REGEX);
      expect(JSON.stringify(firstRes.body)).not.toContain('passwordHash');
      expect(JSON.stringify(firstRes.body)).not.toContain('sensitivehash');
    });
  });
});
