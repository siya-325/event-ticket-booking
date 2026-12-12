import { BookingStatus, Prisma, PrismaClient, Role } from '@prisma/client';
import request from 'supertest';
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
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
      name: role === Role.ADMIN ? 'Concurrency Admin' : 'Concurrency User',
      email: `conc-${role.toLowerCase()}-${emailSuffix}@example.com`,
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
    startsAt: Date;
    ticketPrice: string;
    seatsAvailable: number;
  }> = {},
) {
  return prisma.event.create({
    data: {
      eventCode: overrides.eventCode ?? 'EVT-CONC-001',
      name: 'Concurrency Test Event',
      venue: 'Concurrency Arena',
      category: 'Concert',
      startsAt: overrides.startsAt ?? new Date('2027-08-15T18:00:00.000Z'),
      ticketPrice: new Prisma.Decimal(overrides.ticketPrice ?? '500.00'),
      seatsAvailable: overrides.seatsAvailable ?? 10,
    },
  });
}

async function assertInventoryInvariant(options: {
  eventId: string;
  initialCapacity: number;
  seatsAdded?: number;
}): Promise<void> {
  const [event, confirmedAgg] = await Promise.all([
    prisma.event.findUniqueOrThrow({
      where: { id: options.eventId },
      select: { seatsAvailable: true },
    }),
    prisma.booking.aggregate({
      where: {
        eventId: options.eventId,
        status: BookingStatus.CONFIRMED,
      },
      _sum: { tickets: true },
    }),
  ]);

  const totalConfirmed = confirmedAgg._sum.tickets ?? 0;
  const expectedTotal = options.initialCapacity + (options.seatsAdded ?? 0);

  expect(event.seatsAvailable).toBeGreaterThanOrEqual(0);
  expect(event.seatsAvailable + totalConfirmed).toBe(expectedTotal);
}

async function waitForBlockingLock(
  holderPid: number,
  timeoutMs = 3000,
): Promise<{ pid: number; waitEvent: string | null }> {
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    const blocked = await prisma.$queryRaw<
      Array<{ pid: number; wait_event: string | null }>
    >`
      SELECT a.pid, a.wait_event
      FROM pg_stat_activity a
      WHERE a.datname = current_database()
        AND a.pid <> ${holderPid}
        AND a.wait_event_type = 'Lock'
        AND ${holderPid} = ANY(pg_blocking_pids(a.pid))
    `;

    if (blocked.length > 0) {
      return {
        pid: blocked[0].pid,
        waitEvent: blocked[0].wait_event,
      };
    }

    await new Promise((resolve) => setTimeout(resolve, 15));
  }

  throw new Error(
    `Timed out after ${timeoutMs}ms waiting for PostgreSQL lock contention on PID ${holderPid}.`,
  );
}

describe('Real PostgreSQL Concurrency Verification (Phase 4A)', () => {
  beforeAll(async () => {
    await verifyTestDatabaseSafety(prisma);
  });

  beforeEach(async () => {
    await cleanTestDatabase();
  });

  afterAll(async () => {
    await cleanTestDatabase();
    await prisma.$disconnect();
  });

  it('Scenario 1: prevents concurrent overbooking when two users request 2 tickets each with 3 available', async () => {
    const [userA, userB, event] = await Promise.all([
      createUserFixture(Role.USER, 's1-a'),
      createUserFixture(Role.USER, 's1-b'),
      createEventRecord({ eventCode: 'EVT-CONC-S1', seatsAvailable: 3 }),
    ]);

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 2 }),
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ tickets: 2 }),
    ]);

    const responses = [
      { user: userA, res: resA },
      { user: userB, res: resB },
    ];
    const successes = responses.filter((item) => item.res.status === 201);
    const conflicts = responses.filter((item) => item.res.status === 409);

    expect(successes).toHaveLength(1);
    expect(conflicts).toHaveLength(1);
    expect(conflicts[0].res.body.error.code).toBe('INSUFFICIENT_SEATS');

    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id },
    });
    expect(bookings).toHaveLength(1);
    expect(bookings[0].status).toBe(BookingStatus.CONFIRMED);
    expect(bookings[0].tickets).toBe(2);
    expect(bookings[0].userId).toBe(successes[0].user.id);
    expect(bookings[0].userId).not.toBe(conflicts[0].user.id);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(1);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 3 });
  });

  it('Scenario 2: allows both concurrent requests to succeed when combined demand fits available seats', async () => {
    const [userA, userB, event] = await Promise.all([
      createUserFixture(Role.USER, 's2-a'),
      createUserFixture(Role.USER, 's2-b'),
      createEventRecord({ eventCode: 'EVT-CONC-S2', seatsAvailable: 4 }),
    ]);

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 2 }),
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ tickets: 2 }),
    ]);

    expect(resA.status).toBe(201);
    expect(resB.status).toBe(201);

    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id, status: BookingStatus.CONFIRMED },
    });
    expect(bookings).toHaveLength(2);

    const totalBooked = bookings.reduce((sum, b) => sum + b.tickets, 0);
    expect(totalBooked).toBe(4);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(0);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 4 });
  });

  it('Scenario 3: serializes last-seat contention so exactly one user succeeds and one gets INSUFFICIENT_SEATS', async () => {
    const [userA, userB, event] = await Promise.all([
      createUserFixture(Role.USER, 's3-a'),
      createUserFixture(Role.USER, 's3-b'),
      createEventRecord({ eventCode: 'EVT-CONC-S3', seatsAvailable: 1 }),
    ]);

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userA.token}`)
        .send({ tickets: 1 }),
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${userB.token}`)
        .send({ tickets: 1 }),
    ]);

    const statuses = [resA.status, resB.status].sort();
    expect(statuses).toEqual([201, 409]);

    const conflict = [resA, resB].find((r) => r.status === 409);
    expect(conflict?.body.error.code).toBe('INSUFFICIENT_SEATS');

    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id, status: BookingStatus.CONFIRMED },
    });
    expect(bookings).toHaveLength(1);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(0);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 1 });
  });

  it('Scenario 4: rejects all concurrent requests on a sold-out event without creating bookings', async () => {
    const [u1, u2, u3, u4, event] = await Promise.all([
      createUserFixture(Role.USER, 's4-1'),
      createUserFixture(Role.USER, 's4-2'),
      createUserFixture(Role.USER, 's4-3'),
      createUserFixture(Role.USER, 's4-4'),
      createEventRecord({ eventCode: 'EVT-CONC-S4', seatsAvailable: 0 }),
    ]);

    const responses = await Promise.all(
      [u1, u2, u3, u4].map((u) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${u.token}`)
          .send({ tickets: 1 }),
      ),
    );

    for (const res of responses) {
      expect(res.status).toBe(409);
      expect(res.body.error.code).toBe('INSUFFICIENT_SEATS');
    }

    expect(await prisma.booking.count({ where: { eventId: event.id } })).toBe(
      0,
    );

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(0);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 0 });
  });

  it('Scenario 5: handles 10 competing 1-ticket requests for 5 seats with exactly 5 successes, 5 conflicts, and zero 500s', async () => {
    const users = await Promise.all(
      Array.from({ length: 10 }, (_, idx) =>
        createUserFixture(Role.USER, `s5-${idx}`),
      ),
    );
    const event = await createEventRecord({
      eventCode: 'EVT-CONC-S5',
      seatsAvailable: 5,
    });

    const responses = await Promise.all(
      users.map((u) =>
        request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${u.token}`)
          .send({ tickets: 1 }),
      ),
    );

    const successes = responses.filter((r) => r.status === 201);
    const conflicts = responses.filter((r) => r.status === 409);
    const serverErrors = responses.filter((r) => r.status >= 500);

    expect(serverErrors).toHaveLength(0);
    expect(successes).toHaveLength(5);
    expect(conflicts).toHaveLength(5);
    for (const conflict of conflicts) {
      expect(conflict.body.error.code).toBe('INSUFFICIENT_SEATS');
    }

    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id },
    });
    expect(bookings).toHaveLength(5);
    expect(
      bookings.every((b) => b.status === BookingStatus.CONFIRMED),
    ).toBe(true);
    const totalConfirmed = bookings.reduce((sum, b) => sum + b.tickets, 0);
    expect(totalConfirmed).toBe(5);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(0);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 5 });
  });

  it('Scenario 6: serializes concurrent booking (2 seats) and seat addition (5 seats) on 3 initial seats to yield 6 remaining', async () => {
    const [user, admin, event] = await Promise.all([
      createUserFixture(Role.USER, 's6-usr'),
      createUserFixture(Role.ADMIN, 's6-adm'),
      createEventRecord({ eventCode: 'EVT-CONC-S6', seatsAvailable: 3 }),
    ]);

    const [bookRes, addRes] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 }),
      request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ seats: 5 }),
    ]);

    expect(bookRes.status).toBe(201);
    expect(addRes.status).toBe(200);

    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id },
    });
    expect(bookings).toHaveLength(1);
    expect(bookings[0].tickets).toBe(2);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(6);

    await assertInventoryInvariant({
      eventId: event.id,
      initialCapacity: 3,
      seatsAdded: 5,
    });
  });

  it('Scenario 7: preserves both concurrent seat additions (5 and 7 on 10 initial) to reach 22 without creating bookings', async () => {
    const [adminA, adminB, event] = await Promise.all([
      createUserFixture(Role.ADMIN, 's7-adm-a'),
      createUserFixture(Role.ADMIN, 's7-adm-b'),
      createEventRecord({ eventCode: 'EVT-CONC-S7', seatsAvailable: 10 }),
    ]);

    const [resA, resB] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminA.token}`)
        .send({ seats: 5 }),
      request(app)
        .post(`/api/events/${event.id}/add-seats`)
        .set('Authorization', `Bearer ${adminB.token}`)
        .send({ seats: 7 }),
    ]);

    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);

    const updatedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(updatedEvent.seatsAvailable).toBe(22);
    expect(await prisma.booking.count({ where: { eventId: event.id } })).toBe(
      0,
    );

    await assertInventoryInvariant({
      eventId: event.id,
      initialCapacity: 10,
      seatsAdded: 12,
    });
  });

  it('Scenario 8: enforces mutual exclusivity between concurrent booking and event soft deletion', async () => {
    const [user, admin, event] = await Promise.all([
      createUserFixture(Role.USER, 's8-usr'),
      createUserFixture(Role.ADMIN, 's8-adm'),
      createEventRecord({ eventCode: 'EVT-CONC-S8', seatsAvailable: 10 }),
    ]);

    const [bookRes, deleteRes] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 }),
      request(app)
        .delete(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`),
    ]);

    const persistedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    const bookings = await prisma.booking.findMany({
      where: { eventId: event.id },
    });

    if (bookRes.status === 201) {
      // Outcome A: Booking committed first -> deletion rejected with EVENT_HAS_ACTIVE_BOOKINGS
      expect(deleteRes.status).toBe(409);
      expect(deleteRes.body.error.code).toBe('EVENT_HAS_ACTIVE_BOOKINGS');
      expect(persistedEvent.deletedAt).toBeNull();
      expect(persistedEvent.seatsAvailable).toBe(8);
      expect(bookings).toHaveLength(1);
      expect(bookings[0].tickets).toBe(2);
    } else {
      // Outcome B: Deletion committed first -> booking rejected with EVENT_NOT_FOUND
      expect(deleteRes.status).toBe(200);
      expect(bookRes.status).toBe(404);
      expect(bookRes.body.error.code).toBe('EVENT_NOT_FOUND');
      expect(persistedEvent.deletedAt).toBeInstanceOf(Date);
      expect(persistedEvent.seatsAvailable).toBe(10);
      expect(bookings).toHaveLength(0);
    }

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 10 });
  });

  it('Scenario 9: ensures booking versus concurrent price update produces an internally consistent price snapshot', async () => {
    const [user, admin, event] = await Promise.all([
      createUserFixture(Role.USER, 's9-usr'),
      createUserFixture(Role.ADMIN, 's9-adm'),
      createEventRecord({
        eventCode: 'EVT-CONC-S9',
        ticketPrice: '500.00',
        seatsAvailable: 10,
      }),
    ]);

    const [bookRes, updateRes] = await Promise.all([
      request(app)
        .post(`/api/events/${event.id}/book`)
        .set('Authorization', `Bearer ${user.token}`)
        .send({ tickets: 2 }),
      request(app)
        .put(`/api/events/${event.id}`)
        .set('Authorization', `Bearer ${admin.token}`)
        .send({ ticketPrice: 750.0 }),
    ]);

    expect(bookRes.status).toBe(201);
    expect(updateRes.status).toBe(200);

    const { unitPrice, totalPrice } = bookRes.body.data.booking;
    expect([
      ['500.00', '1000.00'],
      ['750.00', '1500.00'],
    ]).toContainEqual([unitPrice, totalPrice]);

    const persistedEvent = await prisma.event.findUniqueOrThrow({
      where: { id: event.id },
    });
    expect(persistedEvent.ticketPrice.toFixed(2)).toBe('750.00');
    expect(persistedEvent.seatsAvailable).toBe(8);

    const persistedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: bookRes.body.data.booking.id },
    });
    expect(persistedBooking.unitPrice.toFixed(2)).toBe(unitPrice);
    expect(persistedBooking.totalPrice.toFixed(2)).toBe(totalPrice);

    await assertInventoryInvariant({ eventId: event.id, initialCapacity: 10 });
  });

  describe('Scenario 10: deterministic PostgreSQL row-lock contention verification', () => {
    it('blocks a competing booking on the PostgreSQL FOR UPDATE lock and resumes using the latest committed state', async () => {
      const user = await createUserFixture(Role.USER, 's10-latest-usr');
      const event = await createEventRecord({
        eventCode: 'EVT-CONC-S10A',
        ticketPrice: '500.00',
        seatsAvailable: 10,
      });

      const holderClient = new PrismaClient();
      let signalHolderReady!: () => void;
      const holderReady = new Promise<void>((resolve) => {
        signalHolderReady = resolve;
      });
      let signalReleaseLock!: () => void;
      const releaseLock = new Promise<void>((resolve) => {
        signalReleaseLock = resolve;
      });
      let holderPid = 0;

      const safetyTimeout = setTimeout(() => {
        signalReleaseLock();
      }, 6000);

      try {
        const holderTxPromise = holderClient.$transaction(async (tx) => {
          const pidRows = await tx.$queryRaw<Array<{ pid: number }>>`
            SELECT pg_backend_pid() AS pid
          `;
          holderPid = pidRows[0].pid;

          await tx.$queryRaw`
            SELECT id FROM events WHERE id = ${event.id}::uuid FOR UPDATE
          `;
          signalHolderReady();

          await releaseLock;

          // Mutate event state inside the lock holder before committing
          await tx.event.update({
            where: { id: event.id },
            data: {
              seatsAvailable: 2,
              ticketPrice: new Prisma.Decimal('800.00'),
            },
          });
        });

        await holderReady;

        let bookingSettled = false;
        const bookingPromise = request(app)
          .post(`/api/events/${event.id}/book`)
          .set('Authorization', `Bearer ${user.token}`)
          .send({ tickets: 2 })
          .then((res) => {
            bookingSettled = true;
            return res;
          });

        // Prove via pg_stat_activity & pg_blocking_pids that the booking transaction is blocked on holderPid
        const lockInfo = await waitForBlockingLock(holderPid);
        expect(lockInfo.pid).not.toBe(holderPid);
        expect(bookingSettled).toBe(false);

        // Release lock holder so its updates commit and the waiting booking acquires the lock
        signalReleaseLock();
        await holderTxPromise;

        const bookRes = await bookingPromise;
        expect(bookRes.status).toBe(201);
        expect(bookRes.body.data.booking.unitPrice).toBe('800.00');
        expect(bookRes.body.data.booking.totalPrice).toBe('1600.00');
        expect(bookRes.body.data.seatsAvailable).toBe(0);

        const finalEvent = await prisma.event.findUniqueOrThrow({
          where: { id: event.id },
        });
        expect(finalEvent.seatsAvailable).toBe(0);
      } finally {
        clearTimeout(safetyTimeout);
        signalReleaseLock();
        await holderClient.$disconnect();
      }
    });

    it('rejects a waiting booking when the event becomes ineligible (insufficient seats or soft-deleted) while waiting on the lock', async () => {
      const user = await createUserFixture(Role.USER, 's10-ineligible-usr');
      const seatsEvent = await createEventRecord({
        eventCode: 'EVT-CONC-S10B',
        seatsAvailable: 5,
      });
      const deletedEvent = await createEventRecord({
        eventCode: 'EVT-CONC-S10C',
        seatsAvailable: 5,
      });

      // Part 1: Event drops below requested tickets while booking is blocked on FOR UPDATE
      const holderClientA = new PrismaClient();
      let signalReadyA!: () => void;
      const readyA = new Promise<void>((resolve) => {
        signalReadyA = resolve;
      });
      let signalReleaseA!: () => void;
      const releaseA = new Promise<void>((resolve) => {
        signalReleaseA = resolve;
      });
      let pidA = 0;

      const timeoutA = setTimeout(() => signalReleaseA(), 6000);
      try {
        const txA = holderClientA.$transaction(async (tx) => {
          const pidRows = await tx.$queryRaw<Array<{ pid: number }>>`
            SELECT pg_backend_pid() AS pid
          `;
          pidA = pidRows[0].pid;
          await tx.$queryRaw`
            SELECT id FROM events WHERE id = ${seatsEvent.id}::uuid FOR UPDATE
          `;
          signalReadyA();
          await releaseA;
          await tx.event.update({
            where: { id: seatsEvent.id },
            data: { seatsAvailable: 1 },
          });
        });

        await readyA;

        let settledA = false;
        const bookingPromiseA = request(app)
          .post(`/api/events/${seatsEvent.id}/book`)
          .set('Authorization', `Bearer ${user.token}`)
          .send({ tickets: 3 })
          .then((res) => {
            settledA = true;
            return res;
          });

        await waitForBlockingLock(pidA);
        expect(settledA).toBe(false);

        signalReleaseA();
        await txA;

        const resA = await bookingPromiseA;
        expect(resA.status).toBe(409);
        expect(resA.body.error.code).toBe('INSUFFICIENT_SEATS');
        expect(
          await prisma.booking.count({ where: { eventId: seatsEvent.id } }),
        ).toBe(0);
      } finally {
        clearTimeout(timeoutA);
        signalReleaseA();
        await holderClientA.$disconnect();
      }

      // Part 2: Event is soft-deleted while booking is blocked on FOR UPDATE
      const holderClientB = new PrismaClient();
      let signalReadyB!: () => void;
      const readyB = new Promise<void>((resolve) => {
        signalReadyB = resolve;
      });
      let signalReleaseB!: () => void;
      const releaseB = new Promise<void>((resolve) => {
        signalReleaseB = resolve;
      });
      let pidB = 0;

      const timeoutB = setTimeout(() => signalReleaseB(), 6000);
      try {
        const txB = holderClientB.$transaction(async (tx) => {
          const pidRows = await tx.$queryRaw<Array<{ pid: number }>>`
            SELECT pg_backend_pid() AS pid
          `;
          pidB = pidRows[0].pid;
          await tx.$queryRaw`
            SELECT id FROM events WHERE id = ${deletedEvent.id}::uuid FOR UPDATE
          `;
          signalReadyB();
          await releaseB;
          await tx.event.update({
            where: { id: deletedEvent.id },
            data: { deletedAt: new Date() },
          });
        });

        await readyB;

        let settledB = false;
        const bookingPromiseB = request(app)
          .post(`/api/events/${deletedEvent.id}/book`)
          .set('Authorization', `Bearer ${user.token}`)
          .send({ tickets: 2 })
          .then((res) => {
            settledB = true;
            return res;
          });

        await waitForBlockingLock(pidB);
        expect(settledB).toBe(false);

        signalReleaseB();
        await txB;

        const resB = await bookingPromiseB;
        expect(resB.status).toBe(404);
        expect(resB.body.error.code).toBe('EVENT_NOT_FOUND');
        expect(
          await prisma.booking.count({ where: { eventId: deletedEvent.id } }),
        ).toBe(0);
      } finally {
        clearTimeout(timeoutB);
        signalReleaseB();
        await holderClientB.$disconnect();
      }
    });
  });
});
