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

interface EventSeedOptions {
  eventCode: string;
  name?: string;
  venue?: string;
  category?: string;
  startsAt: string | Date;
  ticketPrice?: string;
  seatsAvailable?: number;
  deletedAt?: Date | null;
}

async function createUserFixture(
  role: Role,
  emailSuffix: string,
): Promise<FixtureUser> {
  const user = await prisma.user.create({
    data: {
      name: role === Role.ADMIN ? 'Search Admin' : 'Search User',
      email: `search-${role.toLowerCase()}-${emailSuffix}@example.com`,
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

async function createEventFixture(options: EventSeedOptions) {
  return prisma.event.create({
    data: {
      eventCode: options.eventCode,
      name: options.name ?? `Event ${options.eventCode}`,
      venue: options.venue ?? 'Main Auditorium',
      category: options.category ?? 'Concert',
      startsAt:
        options.startsAt instanceof Date
          ? options.startsAt
          : new Date(options.startsAt),
      ticketPrice: new Prisma.Decimal(options.ticketPrice ?? '500.00'),
      seatsAvailable: options.seatsAvailable ?? 50,
      deletedAt: options.deletedAt ?? null,
    },
  });
}

describe('Event Listing and Search Endpoints (Phase 3)', () => {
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

  describe('GET /api/events', () => {
    it('rejects unauthenticated requests with 401 UNAUTHORIZED', async () => {
      const response = await request(app).get('/api/events');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns an empty array and total 0 when no upcoming events exist', async () => {
      const user = await createUserFixture(Role.USER, 'empty-list');

      const response = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body).toEqual({
        success: true,
        message: expect.any(String),
        data: {
          events: [],
          total: 0,
        },
      });
    });

    it('lists upcoming non-deleted events (including sold-out) sorted deterministically by startsAt asc then id asc', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'list-upcoming');

      await createEventFixture({
        eventCode: 'EVT-PAST',
        startsAt: '2026-12-11T12:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-EXACT-NOW',
        startsAt: '2026-12-12T12:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-DELETED',
        startsAt: '2027-01-10T12:00:00.000Z',
        deletedAt: new Date('2026-12-12T10:00:00.000Z'),
      });

      const laterEvent = await createEventFixture({
        eventCode: 'EVT-LATER',
        startsAt: '2027-02-15T18:00:00.000Z',
        ticketPrice: '0.00',
        seatsAvailable: 0,
      });

      const sameStartOne = await createEventFixture({
        eventCode: 'EVT-SAME-1',
        startsAt: '2027-01-15T18:00:00.000Z',
      });
      const sameStartTwo = await createEventFixture({
        eventCode: 'EVT-SAME-2',
        startsAt: '2027-01-15T18:00:00.000Z',
      });

      const expectedSameOrder = [sameStartOne, sameStartTwo].sort((a, b) =>
        a.id.localeCompare(b.id),
      );

      const response = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${user.token}`);

      expect(response.status).toBe(200);
      expect(response.body.data.total).toBe(3);
      expect(
        response.body.data.events.map((event: { id: string }) => event.id),
      ).toEqual([
        expectedSameOrder[0].id,
        expectedSameOrder[1].id,
        laterEvent.id,
      ]);

      const soldOutSerialized = response.body.data.events[2];
      expect(soldOutSerialized).toMatchObject({
        id: laterEvent.id,
        eventCode: 'EVT-LATER',
        seatsAvailable: 0,
        ticketPrice: '0.00',
        deletedAt: null,
      });
    });

    it('allows ADMIN to pass includePast=true, rejects USER with 403, and keeps soft-deleted excluded', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'list-past-user');
      const admin = await createUserFixture(Role.ADMIN, 'list-past-admin');

      await createEventFixture({
        eventCode: 'EVT-PAST-1',
        startsAt: '2026-12-01T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-UPCOMING-1',
        startsAt: '2027-01-01T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-PAST-DEL',
        startsAt: '2026-12-02T10:00:00.000Z',
        deletedAt: new Date('2026-12-05T10:00:00.000Z'),
      });

      const userForbiddenRes = await request(app)
        .get('/api/events')
        .query({ includePast: 'true' })
        .set('Authorization', `Bearer ${user.token}`);

      expect(userForbiddenRes.status).toBe(403);
      expect(userForbiddenRes.body.error.code).toBe('FORBIDDEN');

      const userFalseRes = await request(app)
        .get('/api/events')
        .query({ includePast: 'false' })
        .set('Authorization', `Bearer ${user.token}`);

      expect(userFalseRes.status).toBe(200);
      expect(userFalseRes.body.data.total).toBe(1);
      expect(userFalseRes.body.data.events[0].eventCode).toBe('EVT-UPCOMING-1');

      const adminPastRes = await request(app)
        .get('/api/events')
        .query({ includePast: 'true' })
        .set('Authorization', `Bearer ${admin.token}`);

      expect(adminPastRes.status).toBe(200);
      expect(adminPastRes.body.data.total).toBe(2);
      expect(
        adminPastRes.body.data.events.map(
          (event: { eventCode: string }) => event.eventCode,
        ),
      ).toEqual(['EVT-PAST-1', 'EVT-UPCOMING-1']);
    });

    it('rejects unsupported boolean values and unknown query parameters on GET /api/events', async () => {
      const admin = await createUserFixture(Role.ADMIN, 'list-bad-query');

      const badBoolRes = await request(app)
        .get('/api/events')
        .query({ includePast: 'yes' })
        .set('Authorization', `Bearer ${admin.token}`);

      expect(badBoolRes.status).toBe(400);
      expect(badBoolRes.body.error.code).toBe('VALIDATION_ERROR');

      const extraParamRes = await request(app)
        .get('/api/events')
        .query({ unexpected: 'value' })
        .set('Authorization', `Bearer ${admin.token}`);

      expect(extraParamRes.status).toBe(400);
      expect(extraParamRes.body.error.code).toBe('VALIDATION_ERROR');
    });
  });

  describe('GET /api/events/search', () => {
    it('rejects unauthenticated search requests with 401 UNAUTHORIZED', async () => {
      const response = await request(app).get('/api/events/search');

      expect(response.status).toBe(401);
      expect(response.body.error.code).toBe('UNAUTHORIZED');
    });

    it('returns standard upcoming events when called without filters and returns empty array when no matches exist', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-empty');

      await createEventFixture({
        eventCode: 'EVT-OLD',
        startsAt: '2026-12-10T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-NEW',
        name: 'Jazz Night',
        startsAt: '2027-01-10T10:00:00.000Z',
      });

      const emptyQueryRes = await request(app)
        .get('/api/events/search')
        .set('Authorization', `Bearer ${user.token}`);

      expect(emptyQueryRes.status).toBe(200);
      expect(emptyQueryRes.body.data.total).toBe(1);
      expect(emptyQueryRes.body.data.events[0].eventCode).toBe('EVT-NEW');

      const noMatchRes = await request(app)
        .get('/api/events/search')
        .query({ name: 'Nonexistent Orchestra' })
        .set('Authorization', `Bearer ${user.token}`);

      expect(noMatchRes.status).toBe(200);
      expect(noMatchRes.body.data).toEqual({
        events: [],
        total: 0,
      });
    });

    it('filters by case-insensitive partial name/venue, exact category, and combines filters with AND logic', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-text');

      await createEventFixture({
        eventCode: 'EVT-1',
        name: 'Ahmedabad Music Festival',
        venue: 'Riverfront Event Centre, Ahmedabad',
        category: 'Concert',
        startsAt: '2027-02-20T12:30:00.000Z',
        ticketPrice: '999.50',
      });
      await createEventFixture({
        eventCode: 'EVT-2',
        name: 'Ahmedabad Tech Expo',
        venue: 'Convention Hall, Ahmedabad',
        category: 'Conference',
        startsAt: '2027-02-21T12:30:00.000Z',
        ticketPrice: '1500.00',
      });
      await createEventFixture({
        eventCode: 'EVT-3',
        name: 'Mumbai Jazz Concert',
        venue: 'Bandra Amphitheatre, Mumbai',
        category: 'Concert Hall',
        startsAt: '2027-02-22T12:30:00.000Z',
        ticketPrice: '800.00',
      });

      const nameRes = await request(app)
        .get('/api/events/search')
        .query({ name: 'MUSIC' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(nameRes.status).toBe(200);
      expect(
        nameRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-1']);

      const venueRes = await request(app)
        .get('/api/events/search')
        .query({ venue: 'ahmedabad' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(venueRes.status).toBe(200);
      expect(
        venueRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-1', 'EVT-2']);

      const categoryExactRes = await request(app)
        .get('/api/events/search')
        .query({ category: 'concert' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(categoryExactRes.status).toBe(200);
      expect(
        categoryExactRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-1']);

      const combinedRes = await request(app)
        .get('/api/events/search')
        .query({
          category: 'Concert',
          venue: 'Ahmedabad',
          maxPrice: '1500',
        })
        .set('Authorization', `Bearer ${user.token}`);
      expect(combinedRes.status).toBe(200);
      expect(
        combinedRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-1']);
    });

    it('treats SQL LIKE wildcards (%, _, \\) literally in name, venue, and category filters', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-wildcards');

      await createEventFixture({
        eventCode: 'EVT-PCT',
        name: '50% Off Gala',
        venue: 'Hall_A\\North',
        category: 'Art_Design',
        startsAt: '2027-02-01T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-BROAD',
        name: '500 Off Gala',
        venue: 'HallXA\\North',
        category: 'ArtXDesign',
        startsAt: '2027-02-02T10:00:00.000Z',
      });

      const pctRes = await request(app)
        .get('/api/events/search')
        .query({ name: '50%' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(pctRes.status).toBe(200);
      expect(
        pctRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-PCT']);

      const venueRes = await request(app)
        .get('/api/events/search')
        .query({ venue: 'Hall_A\\North' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(venueRes.status).toBe(200);
      expect(
        venueRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-PCT']);

      const catRes = await request(app)
        .get('/api/events/search')
        .query({ category: 'art_design' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(catRes.status).toBe(200);
      expect(
        catRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-PCT']);
    });

    it('filters accurately by minPrice, maxPrice, inclusive boundaries, and zero-price filters', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-price');

      await createEventFixture({
        eventCode: 'EVT-FREE',
        startsAt: '2027-02-01T10:00:00.000Z',
        ticketPrice: '0.00',
      });
      await createEventFixture({
        eventCode: 'EVT-500',
        startsAt: '2027-02-02T10:00:00.000Z',
        ticketPrice: '500.00',
      });
      await createEventFixture({
        eventCode: 'EVT-1500',
        startsAt: '2027-02-03T10:00:00.000Z',
        ticketPrice: '1500.00',
      });
      await createEventFixture({
        eventCode: 'EVT-2000',
        startsAt: '2027-02-04T10:00:00.000Z',
        ticketPrice: '2000.00',
      });

      const minRes = await request(app)
        .get('/api/events/search')
        .query({ minPrice: '500.00' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(
        minRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-500', 'EVT-1500', 'EVT-2000']);

      const maxRes = await request(app)
        .get('/api/events/search')
        .query({ maxPrice: '1500' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(
        maxRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-FREE', 'EVT-500', 'EVT-1500']);

      const rangeRes = await request(app)
        .get('/api/events/search')
        .query({ minPrice: '500', maxPrice: '1500' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(
        rangeRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-500', 'EVT-1500']);

      const zeroRes = await request(app)
        .get('/api/events/search')
        .query({ minPrice: '0', maxPrice: '0.00' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(
        zeroRes.body.data.events.map((e: { eventCode: string }) => e.eventCode),
      ).toEqual(['EVT-FREE']);
    });

    it('rejects negative, malformed, empty, and inverted price filters with 400 VALIDATION_ERROR', async () => {
      const user = await createUserFixture(Role.USER, 'search-price-bad');

      const badQueries: Array<Record<string, unknown>> = [
        { minPrice: '-1' },
        { maxPrice: '-0.01' },
        { minPrice: 'abc' },
        { maxPrice: '' },
        { minPrice: '10.123' },
        { maxPrice: '100000000' },
        { minPrice: '1500', maxPrice: '500' },
      ];

      for (const query of badQueries) {
        const res = await request(app)
          .get('/api/events/search')
          .query(query)
          .set('Authorization', `Bearer ${user.token}`);
        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }

      const arrayParamRes = await request(app)
        .get('/api/events/search?minPrice=100&minPrice=200')
        .set('Authorization', `Bearer ${user.token}`);
      expect(arrayParamRes.status).toBe(400);
      expect(arrayParamRes.body.error.code).toBe('VALIDATION_ERROR');
    });

    it('supports inclusive UTC calendar-date filtering including end-of-day, same-day ranges, and next-day midnight exclusion', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-cal-dates');

      await createEventFixture({
        eventCode: 'EVT-BEFORE',
        startsAt: '2027-01-31T23:59:59.999Z',
      });
      await createEventFixture({
        eventCode: 'EVT-START',
        startsAt: '2027-02-01T00:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-SAME-MID',
        startsAt: '2027-02-20T12:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-END-LATE',
        startsAt: '2027-02-28T23:59:59.999Z',
      });
      await createEventFixture({
        eventCode: 'EVT-NEXT-MIDNIGHT',
        startsAt: '2027-03-01T00:00:00.000Z',
      });

      const fullFebRes = await request(app)
        .get('/api/events/search')
        .query({ startDate: '2027-02-01', endDate: '2027-02-28' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(fullFebRes.status).toBe(200);
      expect(
        fullFebRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-START', 'EVT-SAME-MID', 'EVT-END-LATE']);

      const sameDayRes = await request(app)
        .get('/api/events/search')
        .query({ startDate: '2027-02-20', endDate: '2027-02-20' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(sameDayRes.status).toBe(200);
      expect(
        sameDayRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-SAME-MID']);

      const onlyStartRes = await request(app)
        .get('/api/events/search')
        .query({ startDate: '2027-02-28' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(onlyStartRes.status).toBe(200);
      expect(
        onlyStartRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-END-LATE', 'EVT-NEXT-MIDNIGHT']);

      const onlyEndRes = await request(app)
        .get('/api/events/search')
        .query({ endDate: '2027-02-01' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(onlyEndRes.status).toBe(200);
      expect(
        onlyEndRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-BEFORE', 'EVT-START']);
    });

    it('supports explicit timezone-aware timestamps, endBefore exclusive boundary, and IST calendar-date UTC boundaries', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-tz-dates');

      await createEventFixture({
        eventCode: 'EVT-IST-BEFORE',
        startsAt: '2026-12-19T18:29:59.999Z', // 2026-12-19 23:59:59.999 IST
      });
      await createEventFixture({
        eventCode: 'EVT-IST-START',
        startsAt: '2026-12-19T18:30:00.000Z', // 2026-12-20 00:00:00.000 IST
      });
      await createEventFixture({
        eventCode: 'EVT-IST-END',
        startsAt: '2026-12-31T18:29:59.999Z', // 2026-12-31 23:59:59.999 IST
      });
      await createEventFixture({
        eventCode: 'EVT-IST-AFTER',
        startsAt: '2026-12-31T18:30:00.000Z', // 2027-01-01 00:00:00.000 IST
      });

      const istEndBeforeRes = await request(app)
        .get('/api/events/search')
        .query({
          startDate: '2026-12-20T00:00:00+05:30',
          endBefore: '2027-01-01T00:00:00+05:30',
        })
        .set('Authorization', `Bearer ${user.token}`);

      expect(istEndBeforeRes.status).toBe(200);
      expect(
        istEndBeforeRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-IST-START', 'EVT-IST-END']);

      const inclusiveExplicitEndRes = await request(app)
        .get('/api/events/search')
        .query({
          startDate: '2026-12-19T18:30:00.000Z',
          endDate: '2026-12-31T18:30:00.000Z',
        })
        .set('Authorization', `Bearer ${user.token}`);

      expect(inclusiveExplicitEndRes.status).toBe(200);
      expect(
        inclusiveExplicitEndRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-IST-START', 'EVT-IST-END', 'EVT-IST-AFTER']);
    });

    it('rejects invalid calendar dates, conflicting endDate+endBefore, and inverted date ranges with 400 VALIDATION_ERROR', async () => {
      const user = await createUserFixture(Role.USER, 'search-date-bad');

      const invalidDateQueries: Array<Record<string, string>> = [
        { startDate: '2027-02-29' },
        { endDate: '2027-02-30' },
        { startDate: '2027-04-31' },
        { startDate: '2027-02-20T10:00:00' },
        { endBefore: '2027-02-20' },
        { startDate: 'not-a-date' },
        { startDate: '2027-02-21', endDate: '2027-02-20' },
        {
          startDate: '2027-02-20T12:00:00Z',
          endDate: '2027-02-20T11:59:59Z',
        },
        {
          startDate: '2027-02-20T12:00:00Z',
          endBefore: '2027-02-20T12:00:00Z',
        },
        {
          endDate: '2027-02-28',
          endBefore: '2027-03-01T00:00:00Z',
        },
      ];

      for (const query of invalidDateQueries) {
        const res = await request(app)
          .get('/api/events/search')
          .query(query)
          .set('Authorization', `Bearer ${user.token}`);

        expect(res.status).toBe(400);
        expect(res.body.error.code).toBe('VALIDATION_ERROR');
      }
    });

    it('keeps past/started events excluded despite supplied date filters unless ADMIN passes includePast=true', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'search-past-user');
      const admin = await createUserFixture(Role.ADMIN, 'search-past-admin');

      await createEventFixture({
        eventCode: 'EVT-PAST',
        startsAt: '2026-12-10T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-NOW',
        startsAt: '2026-12-12T12:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-FUTURE',
        startsAt: '2026-12-20T10:00:00.000Z',
      });
      await createEventFixture({
        eventCode: 'EVT-PAST-DELETED',
        startsAt: '2026-12-11T10:00:00.000Z',
        deletedAt: new Date('2026-12-11T12:00:00.000Z'),
      });

      const userPastRangeRes = await request(app)
        .get('/api/events/search')
        .query({ startDate: '2026-12-01', endDate: '2026-12-31' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(userPastRangeRes.status).toBe(200);
      expect(
        userPastRangeRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-FUTURE']);

      const userBothPastRes = await request(app)
        .get('/api/events/search')
        .query({ startDate: '2026-12-01', endDate: '2026-12-11' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(userBothPastRes.status).toBe(200);
      expect(userBothPastRes.body.data).toEqual({ events: [], total: 0 });

      const userIncludePastRes = await request(app)
        .get('/api/events/search')
        .query({
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          includePast: 'true',
        })
        .set('Authorization', `Bearer ${user.token}`);
      expect(userIncludePastRes.status).toBe(403);
      expect(userIncludePastRes.body.error.code).toBe('FORBIDDEN');

      const adminIncludePastRes = await request(app)
        .get('/api/events/search')
        .query({
          startDate: '2026-12-01',
          endDate: '2026-12-31',
          includePast: 'true',
        })
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminIncludePastRes.status).toBe(200);
      expect(
        adminIncludePastRes.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-PAST', 'EVT-NOW', 'EVT-FUTURE']);
    });

    it('verifies full administrator vs user authorization matrix for upcoming, sold-out, past, exact-now, booked, and soft-deleted events', async () => {
      vi.useFakeTimers({
        toFake: ['Date'],
        now: new Date('2026-12-12T12:00:00.000Z'),
      });
      const user = await createUserFixture(Role.USER, 'matrix-user');
      const admin = await createUserFixture(Role.ADMIN, 'matrix-admin');

      const pastEvent = await createEventFixture({
        eventCode: 'EVT-MTX-PAST',
        name: 'Winter Jazz Archive',
        category: 'Jazz',
        startsAt: '2026-12-01T10:00:00.000Z',
        seatsAvailable: 25,
        ticketPrice: '500.00',
      });
      await createEventFixture({
        eventCode: 'EVT-MTX-PAST-SO',
        name: 'Sold Out Past Jazz',
        category: 'Jazz',
        startsAt: '2026-12-05T10:00:00.000Z',
        seatsAvailable: 0,
        ticketPrice: '750.00',
      });
      await createEventFixture({
        eventCode: 'EVT-MTX-NOW',
        name: 'Exact Start Jazz',
        category: 'Jazz',
        startsAt: '2026-12-12T12:00:00.000Z',
        seatsAvailable: 10,
        ticketPrice: '400.00',
      });
      await createEventFixture({
        eventCode: 'EVT-MTX-UP',
        name: 'Upcoming Jazz Night',
        category: 'Jazz',
        startsAt: '2027-01-10T10:00:00.000Z',
        seatsAvailable: 40,
        ticketPrice: '600.00',
      });
      await createEventFixture({
        eventCode: 'EVT-MTX-UP-SO',
        name: 'Upcoming Sold Out Jazz',
        category: 'Jazz',
        startsAt: '2027-01-15T10:00:00.000Z',
        seatsAvailable: 0,
        ticketPrice: '800.00',
      });
      await createEventFixture({
        eventCode: 'EVT-MTX-DEL',
        name: 'Deleted Jazz Gala',
        category: 'Jazz',
        startsAt: '2026-12-03T10:00:00.000Z',
        seatsAvailable: 15,
        deletedAt: new Date('2026-12-04T00:00:00.000Z'),
      });

      await prisma.booking.create({
        data: {
          userId: user.id,
          eventId: pastEvent.id,
          tickets: 2,
          unitPrice: new Prisma.Decimal('500.00'),
          totalPrice: new Prisma.Decimal('1000.00'),
          status: BookingStatus.CONFIRMED,
        },
      });

      const userDefaultList = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${user.token}`);
      expect(userDefaultList.status).toBe(200);
      expect(
        userDefaultList.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-MTX-UP', 'EVT-MTX-UP-SO']);

      const adminDefaultList = await request(app)
        .get('/api/events')
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminDefaultList.status).toBe(200);
      expect(
        adminDefaultList.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual(['EVT-MTX-UP', 'EVT-MTX-UP-SO']);

      const adminIncludePastList = await request(app)
        .get('/api/events')
        .query({ includePast: 'true' })
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminIncludePastList.status).toBe(200);
      expect(adminIncludePastList.body.data.total).toBe(5);
      expect(
        adminIncludePastList.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual([
        'EVT-MTX-PAST',
        'EVT-MTX-PAST-SO',
        'EVT-MTX-NOW',
        'EVT-MTX-UP',
        'EVT-MTX-UP-SO',
      ]);

      const userIncludePastList = await request(app)
        .get('/api/events')
        .query({ includePast: 'true' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(userIncludePastList.status).toBe(403);
      expect(userIncludePastList.body.error.code).toBe('FORBIDDEN');

      const adminIncludePastSearch = await request(app)
        .get('/api/events/search')
        .query({
          name: 'Jazz',
          category: 'jazz',
          minPrice: '500',
          includePast: 'true',
        })
        .set('Authorization', `Bearer ${admin.token}`);
      expect(adminIncludePastSearch.status).toBe(200);
      expect(
        adminIncludePastSearch.body.data.events.map(
          (e: { eventCode: string }) => e.eventCode,
        ),
      ).toEqual([
        'EVT-MTX-PAST',
        'EVT-MTX-PAST-SO',
        'EVT-MTX-UP',
        'EVT-MTX-UP-SO',
      ]);

      const userIncludePastSearch = await request(app)
        .get('/api/events/search')
        .query({ name: 'Jazz', includePast: 'true' })
        .set('Authorization', `Bearer ${user.token}`);
      expect(userIncludePastSearch.status).toBe(403);
      expect(userIncludePastSearch.body.error.code).toBe('FORBIDDEN');
    });
  });
});
