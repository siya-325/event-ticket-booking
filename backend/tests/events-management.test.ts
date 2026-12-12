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
      name: role === Role.ADMIN ? 'Test Admin' : 'Test User',
      email: `${role.toLowerCase()}-${emailSuffix}@example.com`,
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

function buildValidEventPayload(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    eventCode: 'EVT-009',
    name: 'Ahmedabad Music Festival',
    venue: 'Riverfront Event Centre, Ahmedabad',
    category: 'Concert',
    startsAt: '2027-02-20T18:00:00+05:30',
    ticketPrice: 999.5,
    seatsAvailable: 150,
    ...overrides,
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
      eventCode: overrides.eventCode ?? 'EVT-BASE',
      name: overrides.name ?? 'Original Event Name',
      venue: overrides.venue ?? 'Original Venue',
      category: overrides.category ?? 'Concert',
      startsAt: overrides.startsAt ?? new Date('2027-03-10T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '500.00'),
      seatsAvailable: overrides.seatsAvailable ?? 100,
      deletedAt: overrides.deletedAt ?? null,
    },
  });
}

async function createBookingRecord(options: {
  userId: string;
  eventId: string;
  tickets?: number;
  unitPrice?: string;
  status?: BookingStatus;
}) {
  const tickets = options.tickets ?? 2;
  const unitPrice = new Prisma.Decimal(options.unitPrice ?? '500.00');
  const totalPrice = unitPrice.mul(tickets);

  return prisma.booking.create({
    data: {
      userId: options.userId,
      eventId: options.eventId,
      tickets,
      unitPrice,
      totalPrice,
      status: options.status ?? BookingStatus.CONFIRMED,
      cancelledAt:
        options.status === BookingStatus.CANCELLED ? new Date() : null,
    },
  });
}

describe('Event Management Endpoints (Phase 3)', () => {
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

  describe('POST /api/events', () => {
    it('creates an event as ADMIN and persists it in PostgreSQL with UTC timestamp and 2-decimal price string', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-success');

      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload());

      expect(response.status).toBe(201);
      expect(response.body).toEqual({
        success: true,
        message: 'Event created successfully.',
        data: {
          event: {
            id: expect.stringMatching(
              /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
            ),
            eventCode: 'EVT-009',
            name: 'Ahmedabad Music Festival',
            venue: 'Riverfront Event Centre, Ahmedabad',
            category: 'Concert',
            startsAt: '2027-02-20T12:30:00.000Z',
            ticketPrice: '999.50',
            seatsAvailable: 150,
            createdAt: expect.any(String),
            updatedAt: expect.any(String),
            deletedAt: null,
          },
        },
      });

      const dbEvent = await prisma.event.findUnique({
        where: { id: response.body.data.event.id },
      });
      expect(dbEvent).not.toBeNull();
      expect(dbEvent?.eventCode).toBe('EVT-009');
      expect(dbEvent?.startsAt.toISOString()).toBe('2027-02-20T12:30:00.000Z');
      expect(dbEvent?.ticketPrice.toFixed(2)).toBe('999.50');
      expect(dbEvent?.seatsAvailable).toBe(150);
      expect(dbEvent?.deletedAt).toBeNull();
    });

    it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const response = await request(app)
        .post('/api/events')
        .send(buildValidEventPayload());

      expect(response.status).toBe(401);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'UNAUTHORIZED',
          message: expect.any(String),
        },
      });
      expect(await prisma.event.count()).toBe(0);
    });

    it('rejects regular USER requests with 403 FORBIDDEN', async () => {
      const user = await createUserFixture(Role.USER, 'create-forbidden');

      const response = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${user.token}`)
        .send(buildValidEventPayload());

      expect(response.status).toBe(403);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'FORBIDDEN',
          message: expect.any(String),
        },
      });
      expect(await prisma.event.count()).toBe(0);
    });

    it('rejects missing required fields and unsupported request fields with 400 VALIDATION_ERROR', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-validation');

      const missingRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          eventCode: 'EVT-010',
          name: 'Partial Payload',
        });

      expect(missingRes.status).toBe(400);
      expect(missingRes.body.success).toBe(false);
      expect(missingRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(missingRes.body.error.details.length).toBeGreaterThan(0);

      const extraFieldRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload({ deletedAt: null, extraProp: 'nope' }));

      expect(extraFieldRes.status).toBe(400);
      expect(extraFieldRes.body.success).toBe(false);
      expect(extraFieldRes.body.error.code).toBe('VALIDATION_ERROR');
      expect(await prisma.event.count()).toBe(0);
    });

    it('normalizes eventCode whitespace and casing, and enforces uniqueness across active and soft-deleted events', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-code');

      const firstRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: '  evt-009  ',
            name: '  Spring Gala  ',
            venue: '  Grand Hall  ',
            category: '  Concert  ',
          }),
        );

      expect(firstRes.status).toBe(201);
      expect(firstRes.body.data.event.eventCode).toBe('EVT-009');
      expect(firstRes.body.data.event.name).toBe('Spring Gala');
      expect(firstRes.body.data.event.venue).toBe('Grand Hall');
      expect(firstRes.body.data.event.category).toBe('Concert');

      const duplicateExactRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload({ eventCode: 'EVT-009' }));

      expect(duplicateExactRes.status).toBe(409);
      expect(duplicateExactRes.body).toEqual({
        success: false,
        error: {
          code: 'EVENT_CODE_ALREADY_EXISTS',
          message: expect.any(String),
        },
      });

      const duplicateCaseRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload({ eventCode: 'Evt-009' }));

      expect(duplicateCaseRes.status).toBe(409);
      expect(duplicateCaseRes.body.error.code).toBe(
        'EVENT_CODE_ALREADY_EXISTS',
      );

      await prisma.event.create({
        data: {
          eventCode: 'EVT-SOFT-DEL',
          name: 'Soft Deleted Event',
          venue: 'Old Venue',
          category: 'Theatre',
          startsAt: new Date('2027-03-01T10:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('250.00'),
          seatsAvailable: 20,
          deletedAt: new Date('2026-12-01T10:00:00.000Z'),
        },
      });

      const duplicateSoftDeletedRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload({ eventCode: 'evt-soft-del' }));

      expect(duplicateSoftDeletedRes.status).toBe(409);
      expect(duplicateSoftDeletedRes.body.error.code).toBe(
        'EVENT_CODE_ALREADY_EXISTS',
      );
      expect(await prisma.event.count()).toBe(2);
    });

    it('handles concurrent duplicate eventCode creations safely with 409 EVENT_CODE_ALREADY_EXISTS', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-concurrent');

      const [resA, resB] = await Promise.all([
        request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(buildValidEventPayload({ eventCode: 'EVT-RACE-01' })),
        request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(buildValidEventPayload({ eventCode: 'evt-race-01' })),
      ]);

      const statuses = [resA.status, resB.status].sort((a, b) => a - b);
      expect(statuses).toEqual([201, 409]);

      const conflictRes = resA.status === 409 ? resA : resB;
      expect(conflictRes.body.error.code).toBe('EVENT_CODE_ALREADY_EXISTS');
      expect(await prisma.event.count()).toBe(1);
    });

    it('rejects invalid ticketPrice values (negative, >2 decimals, >Decimal(10,2), numeric strings)', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-price');

      const invalidPrices = [
        -1,
        -0.01,
        19.999,
        0.001,
        100000000,
        '999.50',
        null,
      ];

      for (const ticketPrice of invalidPrices) {
        const res = await request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(
            buildValidEventPayload({
              eventCode: `EVT-P-${String(ticketPrice)}`.slice(0, 20),
              ticketPrice,
            }),
          );

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      expect(await prisma.event.count()).toBe(0);
    });

    it('rejects invalid seatsAvailable values (negative, fractional, >INT4 max, numeric strings)', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-seats');

      const invalidSeats = [-1, 10.5, 2147483648, '100', null];

      for (const seatsAvailable of invalidSeats) {
        const res = await request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(
            buildValidEventPayload({
              eventCode: `EVT-S-${String(seatsAvailable)}`.slice(0, 20),
              seatsAvailable,
            }),
          );

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      expect(await prisma.event.count()).toBe(0);
    });

    it('rejects invalid datetimes, missing timezones, and invalid calendar dates', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-dates-bad');

      const invalidDates = [
        'not-a-date',
        '2027-02-20',
        '2027-02-20T18:00:00',
        '2027-02-29T18:00:00Z',
        '2027-02-30T18:00:00Z',
        '2027-04-31T18:00:00+05:30',
        '2027-13-01T18:00:00Z',
      ];

      for (let idx = 0; idx < invalidDates.length; idx += 1) {
        const res = await request(app)
          .post('/api/events')
          .set('Authorization', `Bearer ${admin.token}`)
          .send(
            buildValidEventPayload({
              eventCode: `EVT-DATE-${idx}`,
              startsAt: invalidDates[idx],
            }),
          );

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      expect(await prisma.event.count()).toBe(0);
    });

    it('rejects past start times, elapsed times on the current day, and the exact current instant with 400 INVALID_EVENT_DATE', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'create-past');

      const pastRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: 'EVT-PAST-1',
            startsAt: '2026-12-11T12:00:00.000Z',
          }),
        );

      expect(pastRes.status).toBe(400);
      expect(pastRes.body.error.code).toBe('INVALID_EVENT_DATE');

      const elapsedTodayRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: 'EVT-PAST-2',
            startsAt: '2026-12-12T11:59:59.000Z',
          }),
        );

      expect(elapsedTodayRes.status).toBe(400);
      expect(elapsedTodayRes.body.error.code).toBe('INVALID_EVENT_DATE');

      const currentInstantRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: 'EVT-PAST-3',
            startsAt: '2026-12-12T12:00:00.000Z',
          }),
        );

      expect(currentInstantRes.status).toBe(400);
      expect(currentInstantRes.body.error.code).toBe('INVALID_EVENT_DATE');
      expect(await prisma.event.count()).toBe(0);
    });

    it('allows zero-price and zero-seat events and serializes decimal prices with two decimal places', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'create-zero');

      const freeRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: 'EVT-FREE',
            ticketPrice: 0,
            seatsAvailable: 0,
          }),
        );

      expect(freeRes.status).toBe(201);
      expect(freeRes.body.data.event.ticketPrice).toBe('0.00');
      expect(freeRes.body.data.event.seatsAvailable).toBe(0);

      const wholePriceRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(
          buildValidEventPayload({
            eventCode: 'EVT-WHOLE',
            ticketPrice: 500,
          }),
        );

      expect(wholePriceRes.status).toBe(201);
      expect(wholePriceRes.body.data.event.ticketPrice).toBe('500.00');
    });
  });

  describe('PUT /api/events/:id', () => {
    it('partially updates an event as ADMIN while preserving unspecified fields', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'update-partial');
      const existing = await createEventRecord({
        eventCode: 'EVT-UPD-1',
        name: 'Ahmedabad Music Festival',
        venue: 'Riverfront Event Centre, Ahmedabad',
        category: 'Concert',
        startsAt: new Date('2027-02-20T12:30:00.000Z'),
        ticketPrice: '999.50',
        seatsAvailable: 150,
      });

      const response = await request(app)
        .put(`/api/events/${existing.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          name: '  Ahmedabad Music Festival — Special Edition  ',
          ticketPrice: 1299.0,
        });

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Event updated successfully.',
        data: {
          event: {
            id: existing.id,
            eventCode: 'EVT-UPD-1',
            name: 'Ahmedabad Music Festival — Special Edition',
            venue: 'Riverfront Event Centre, Ahmedabad',
            category: 'Concert',
            startsAt: '2027-02-20T12:30:00.000Z',
            ticketPrice: '1299.00',
            seatsAvailable: 150,
            createdAt: existing.createdAt.toISOString(),
            updatedAt: expect.any(String),
            deletedAt: null,
          },
        },
      });
    });

    it('rejects unauthenticated and non-admin update requests while leaving the event unchanged', async () => {
      const user = await createUserFixture(Role.USER, 'update-forbidden');
      const existing = await createEventRecord({ eventCode: 'EVT-AUTH-UPD' });

      const unauthRes = await request(app)
        .put(`/api/events/${existing.id}`)
        .send({ name: 'Hacked Name' });
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

      const userRes = await request(app)
        .put(`/api/events/${existing.id}`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ name: 'Hacked Name' });
      expect(userRes.status).toBe(403);
      expect(userRes.body.error.code).toBe('FORBIDDEN');

      const unchanged = await prisma.event.findUnique({
        where: { id: existing.id },
      });
      expect(unchanged?.name).toBe('Original Event Name');
    });

    it('returns 400 VALIDATION_ERROR for invalid UUID and 404 EVENT_NOT_FOUND for nonexistent or soft-deleted events', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'update-not-found');
      const softDeleted = await createEventRecord({
        eventCode: 'EVT-DEL-UPD',
        deletedAt: new Date('2026-12-01T10:00:00.000Z'),
      });

      const badUuidRes = await request(app)
        .put('/api/events/not-a-uuid')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Updated Name' });
      expect(badUuidRes.status).toBe(400);
      expect(badUuidRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingRes = await request(app)
        .put('/api/events/00000000-0000-4000-8000-000000000000')
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Updated Name' });
      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const deletedRes = await request(app)
        .put(`/api/events/${softDeleted.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Updated Name' });
      expect(deletedRes.status).toBe(404);
      expect(deletedRes.body.error.code).toBe('EVENT_NOT_FOUND');
    });

    it('rejects empty updates, unsupported fields, direct seatsAvailable edits, and invalid ticketPrice without mutating the event', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'update-invalid-body');
      const existing = await createEventRecord({
        eventCode: 'EVT-VALID-1',
        ticketPrice: '500.00',
        seatsAvailable: 100,
      });

      const invalidPayloads: Array<Record<string, unknown>> = [
        {},
        { seatsAvailable: 200 },
        { id: '00000000-0000-4000-8000-000000000001' },
        { deletedAt: null },
        { unknownField: 'bad' },
        { ticketPrice: -10 },
        { ticketPrice: 12.345 },
        { ticketPrice: 100000000 },
        { ticketPrice: '500.00' },
      ];

      for (const payload of invalidPayloads) {
        const res = await request(app)
          .put(`/api/events/${existing.id}`)
          .set('Authorization', `Bearer ${admin.token}`)
          .send(payload);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const persisted = await prisma.event.findUnique({
        where: { id: existing.id },
      });
      expect(persisted?.seatsAvailable).toBe(100);
      expect(persisted?.ticketPrice.toFixed(2)).toBe('500.00');
    });

    it('allows retaining existing eventCode and rejects duplicate eventCodes (including case-insensitive and soft-deleted)', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'update-code');
      const target = await createEventRecord({ eventCode: 'EVT-TARGET' });
      await createEventRecord({ eventCode: 'EVT-OTHER' });
      await createEventRecord({
        eventCode: 'EVT-SOFT-OTHER',
        deletedAt: new Date('2026-12-01T00:00:00.000Z'),
      });

      const retainRes = await request(app)
        .put(`/api/events/${target.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ eventCode: '  evt-target  ', name: 'Renamed Target' });
      expect(retainRes.status).toBe(200);
      expect(retainRes.body.data.event.eventCode).toBe('EVT-TARGET');
      expect(retainRes.body.data.event.name).toBe('Renamed Target');

      const dupActiveRes = await request(app)
        .put(`/api/events/${target.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ eventCode: 'evt-other' });
      expect(dupActiveRes.status).toBe(409);
      expect(dupActiveRes.body.error.code).toBe('EVENT_CODE_ALREADY_EXISTS');

      const dupSoftDeletedRes = await request(app)
        .put(`/api/events/${target.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ eventCode: 'evt-soft-other' });
      expect(dupSoftDeletedRes.status).toBe(409);
      expect(dupSoftDeletedRes.body.error.code).toBe(
        'EVENT_CODE_ALREADY_EXISTS',
      );

      const persisted = await prisma.event.findUnique({
        where: { id: target.id },
      });
      expect(persisted?.eventCode).toBe('EVT-TARGET');
    });

    it('enforces rescheduling rules for upcoming and past events', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'update-dates');

      const upcoming = await createEventRecord({
        eventCode: 'EVT-UP-DATE',
        startsAt: new Date('2027-01-10T10:00:00.000Z'),
      });

      const rescheduleFutureRes = await request(app)
        .put(`/api/events/${upcoming.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2027-02-10T18:00:00+05:30' });
      expect(rescheduleFutureRes.status).toBe(200);
      expect(rescheduleFutureRes.body.data.event.startsAt).toBe(
        '2027-02-10T12:30:00.000Z',
      );

      const reschedulePastRes = await request(app)
        .put(`/api/events/${upcoming.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2026-12-11T10:00:00.000Z' });
      expect(reschedulePastRes.status).toBe(400);
      expect(reschedulePastRes.body.error.code).toBe('INVALID_EVENT_DATE');

      const upcomingAfterPastReject = await prisma.event.findUnique({
        where: { id: upcoming.id },
      });
      expect(upcomingAfterPastReject?.startsAt.toISOString()).toBe(
        '2027-02-10T12:30:00.000Z',
      );

      const rescheduleElapsedTodayRes = await request(app)
        .put(`/api/events/${upcoming.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2026-12-12T11:59:59.000Z' });
      expect(rescheduleElapsedTodayRes.status).toBe(400);
      expect(rescheduleElapsedTodayRes.body.error.code).toBe(
        'INVALID_EVENT_DATE',
      );

      const upcomingAfterTodayReject = await prisma.event.findUnique({
        where: { id: upcoming.id },
      });
      expect(upcomingAfterTodayReject?.startsAt.toISOString()).toBe(
        '2027-02-10T12:30:00.000Z',
      );

      const pastEvent = await createEventRecord({
        eventCode: 'EVT-PAST-UPD',
        startsAt: new Date('2026-12-01T12:30:00.000Z'),
      });

      const pastDescriptiveRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Past Event Renamed', venue: 'New Archive Hall' });
      expect(pastDescriptiveRes.status).toBe(200);
      expect(pastDescriptiveRes.body.data.event.name).toBe(
        'Past Event Renamed',
      );
      expect(pastDescriptiveRes.body.data.event.startsAt).toBe(
        '2026-12-01T12:30:00.000Z',
      );

      const pastUnchangedStartRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          startsAt: '2026-12-01T18:00:00+05:30',
          venue: 'Updated Venue With Unchanged Start',
        });
      expect(pastUnchangedStartRes.status).toBe(200);
      expect(pastUnchangedStartRes.body.data.event.venue).toBe(
        'Updated Venue With Unchanged Start',
      );

      const pastRescheduleFutureRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2027-04-01T10:00:00.000Z' });
      expect(pastRescheduleFutureRes.status).toBe(200);
      expect(pastRescheduleFutureRes.body.data.event.startsAt).toBe(
        '2027-04-01T10:00:00.000Z',
      );
    });

    it('rejects moving a past event to another past date and preserves existing startsAt in PostgreSQL on rejected reschedules', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(
        Role.ADMIN,
        'update-past-to-past-adm',
      );

      const originalPastStart = new Date('2026-12-01T12:30:00.000Z');
      const pastEvent = await createEventRecord({
        eventCode: 'EVT-PAST-TO-PAST',
        startsAt: originalPastStart,
      });

      const moveToEarlierPastRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2026-11-20T12:30:00.000Z' });
      expect(moveToEarlierPastRes.status).toBe(400);
      expect(moveToEarlierPastRes.body.error.code).toBe('INVALID_EVENT_DATE');

      const dbAfterEarlierPast = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      expect(dbAfterEarlierPast?.startsAt.toISOString()).toBe(
        originalPastStart.toISOString(),
      );

      const moveToLaterPastRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2026-12-10T12:30:00.000Z' });
      expect(moveToLaterPastRes.status).toBe(400);
      expect(moveToLaterPastRes.body.error.code).toBe('INVALID_EVENT_DATE');

      const dbAfterLaterPast = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      expect(dbAfterLaterPast?.startsAt.toISOString()).toBe(
        originalPastStart.toISOString(),
      );

      const moveToCurrentInstantRes = await request(app)
        .put(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ startsAt: '2026-12-12T12:00:00.000Z' });
      expect(moveToCurrentInstantRes.status).toBe(400);
      expect(moveToCurrentInstantRes.body.error.code).toBe(
        'INVALID_EVENT_DATE',
      );

      const dbAfterCurrentInstant = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      expect(dbAfterCurrentInstant?.startsAt.toISOString()).toBe(
        originalPastStart.toISOString(),
      );
    });

    it('allows future rescheduling and price updates with confirmed bookings without altering booking quantities, statuses, or prices', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'update-bookings-adm');
      const customer = await createUserFixture(
        Role.USER,
        'update-bookings-usr',
      );

      const event = await createEventRecord({
        eventCode: 'EVT-BOOKED',
        startsAt: new Date('2027-03-01T10:00:00.000Z'),
        ticketPrice: '500.00',
      });
      const booking = await createBookingRecord({
        userId: customer.id,
        eventId: event.id,
        tickets: 2,
        unitPrice: '500.00',
        status: BookingStatus.CONFIRMED,
      });

      const response = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({
          startsAt: '2027-04-01T10:00:00.000Z',
          ticketPrice: 750.0,
        });

      expect(response.status).toBe(200);
      expect(response.body.data.event.ticketPrice).toBe('750.00');
      expect(response.body.data.event.startsAt).toBe(
        '2027-04-01T10:00:00.000Z',
      );

      const unchangedBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
      });
      expect(unchangedBooking?.tickets).toBe(2);
      expect(unchangedBooking?.status).toBe(BookingStatus.CONFIRMED);
      expect(unchangedBooking?.unitPrice.toFixed(2)).toBe('500.00');
      expect(unchangedBooking?.totalPrice.toFixed(2)).toBe('1000.00');
    });
  });

  describe('DELETE /api/events/:id', () => {
    it('soft-deletes an upcoming event without bookings as ADMIN and excludes it from listing, search, historical access, updates, and code reuse', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'delete-success');
      const event = await createEventRecord({
        eventCode: 'EVT-DEL-OK',
        name: 'Removable Concert',
        startsAt: new Date('2027-05-01T18:00:00.000Z'),
      });

      const deleteRes = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(deleteRes.status).toBe(200);
      expect(deleteRes.body).toEqual({
        success: true,
        message: 'Event deleted successfully.',
      });

      const dbEvent = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(dbEvent).not.toBeNull();
      expect(dbEvent?.deletedAt).toBeInstanceOf(Date);

      const listRes = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(listRes.status).toBe(200);
      expect(listRes.body.data.events).toEqual([]);

      const searchRes = await request(app)
        .get('/api/events/search')
        .query({ name: 'Removable' })
        .set('Authorization', `Bearer ${admin.token}`);
      expect(searchRes.status).toBe(200);
      expect(searchRes.body.data.events).toEqual([]);

      const historicalListRes = await request(app)
        .get('/api/events')
        .query({ includePast: 'true' })
        .set('Authorization', `Bearer ${admin.token}`);
      expect(historicalListRes.status).toBe(200);
      expect(historicalListRes.body.data.events).toEqual([]);

      const updateDeletedRes = await request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ name: 'Cannot Update Deleted' });
      expect(updateDeletedRes.status).toBe(404);
      expect(updateDeletedRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const reuseCodeRes = await request(app)
        .post('/api/events')
        .set('Authorization', `Bearer ${admin.token}`)
        .send(buildValidEventPayload({ eventCode: 'evt-del-ok' }));
      expect(reuseCodeRes.status).toBe(409);
      expect(reuseCodeRes.body.error.code).toBe('EVENT_CODE_ALREADY_EXISTS');
    });

    it('rejects unauthenticated and non-admin delete requests without modifying the event', async () => {
      const user = await createUserFixture(Role.USER, 'delete-forbidden');
      const event = await createEventRecord({ eventCode: 'EVT-DEL-AUTH' });

      const unauthRes = await request(app).delete(`/api/events/${event.id}`);
      expect(unauthRes.status).toBe(401);
      expect(unauthRes.body.error.code).toBe('UNAUTHORIZED');

      const userRes = await request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${user.token}`);
      expect(userRes.status).toBe(403);
      expect(userRes.body.error.code).toBe('FORBIDDEN');

      const persisted = await prisma.event.findUnique({
        where: { id: event.id },
      });
      expect(persisted?.deletedAt).toBeNull();
    });

    it('returns 400 VALIDATION_ERROR for invalid UUID and 404 EVENT_NOT_FOUND for nonexistent or already-deleted events', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'delete-not-found');
      const alreadyDeleted = await createEventRecord({
        eventCode: 'EVT-ALREADY-DEL',
        deletedAt: new Date('2026-12-01T10:00:00.000Z'),
      });

      const badUuidRes = await request(app)
        .delete('/api/events/not-a-uuid')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(badUuidRes.status).toBe(400);
      expect(badUuidRes.body.error.code).toBe('VALIDATION_ERROR');

      const missingRes = await request(app)
        .delete('/api/events/00000000-0000-4000-8000-000000000000')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(missingRes.status).toBe(404);
      expect(missingRes.body.error.code).toBe('EVENT_NOT_FOUND');

      const repeatDeleteRes = await request(app)
        .delete(`/api/events/${alreadyDeleted.id}`)
        .set('Authorization', `Bearer ${admin.token}`);
      expect(repeatDeleteRes.status).toBe(404);
      expect(repeatDeleteRes.body.error.code).toBe('EVENT_NOT_FOUND');
    });

    it('rejects deletion of an upcoming event with confirmed bookings with 409 EVENT_HAS_ACTIVE_BOOKINGS and leaves records intact', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'delete-active-adm');
      const customer = await createUserFixture(Role.USER, 'delete-active-usr');

      const upcomingEvent = await createEventRecord({
        eventCode: 'EVT-CONFIRMED',
        startsAt: new Date('2027-01-15T18:00:00.000Z'),
      });
      const booking = await createBookingRecord({
        userId: customer.id,
        eventId: upcomingEvent.id,
        status: BookingStatus.CONFIRMED,
      });

      const response = await request(app)
        .delete(`/api/events/${upcomingEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(response.status).toBe(409);
      expect(response.body).toEqual({
        success: false,
        error: {
          code: 'EVENT_HAS_ACTIVE_BOOKINGS',
          message: expect.stringMatching(/confirmed bookings/i),
        },
      });

      const persistedEvent = await prisma.event.findUnique({
        where: { id: upcomingEvent.id },
      });
      expect(persistedEvent?.deletedAt).toBeNull();

      const persistedBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
      });
      expect(persistedBooking?.status).toBe(BookingStatus.CONFIRMED);
    });

    it('allows deletion of an upcoming event with only cancelled bookings and preserves booking records', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'delete-cancelled-adm');
      const customer = await createUserFixture(
        Role.USER,
        'delete-cancelled-usr',
      );

      const upcomingEvent = await createEventRecord({
        eventCode: 'EVT-CANCELLED-ONLY',
        startsAt: new Date('2027-01-20T18:00:00.000Z'),
      });
      const booking = await createBookingRecord({
        userId: customer.id,
        eventId: upcomingEvent.id,
        status: BookingStatus.CANCELLED,
      });

      const response = await request(app)
        .delete(`/api/events/${upcomingEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Event deleted successfully.',
      });

      const deletedEvent = await prisma.event.findUnique({
        where: { id: upcomingEvent.id },
      });
      expect(deletedEvent?.deletedAt).toBeInstanceOf(Date);

      const preservedBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
      });
      expect(preservedBooking).not.toBeNull();
      expect(preservedBooking?.status).toBe(BookingStatus.CANCELLED);
    });

    it('allows soft deletion of a past event with historical confirmed bookings and preserves historical bookings', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const admin = await createUserFixture(Role.ADMIN, 'delete-past-adm');
      const customer = await createUserFixture(Role.USER, 'delete-past-usr');

      const pastEvent = await createEventRecord({
        eventCode: 'EVT-PAST-BOOKED',
        startsAt: new Date('2026-12-01T18:00:00.000Z'),
      });
      const booking = await createBookingRecord({
        userId: customer.id,
        eventId: pastEvent.id,
        status: BookingStatus.CONFIRMED,
      });

      const response = await request(app)
        .delete(`/api/events/${pastEvent.id}`)
        .set('Authorization', `Bearer ${admin.token}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: 'Event deleted successfully.',
      });

      const deletedEvent = await prisma.event.findUnique({
        where: { id: pastEvent.id },
      });
      expect(deletedEvent?.deletedAt).toBeInstanceOf(Date);

      const preservedBooking = await prisma.booking.findUnique({
        where: { id: booking.id },
      });
      expect(preservedBooking).not.toBeNull();
      expect(preservedBooking?.status).toBe(BookingStatus.CONFIRMED);
    });
  });
});
