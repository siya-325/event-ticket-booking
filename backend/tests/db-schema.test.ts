import { BookingStatus, Prisma, Role } from '@prisma/client';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { verifyTestDatabaseSafety } from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';
import { cleanTestDatabase } from './helpers/test-db';

describe('Database Schema, Constraints, and Relationships', () => {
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

  it('connects to the isolated test PostgreSQL database', async () => {
    const result = await prisma.$queryRaw<
      Array<{ ok: number }>
    >`SELECT 1 AS ok`;
    expect(result).toEqual([{ ok: 1 }]);
  });

  it('creates and retrieves a user with default USER role and UUID id', async () => {
    const created = await prisma.user.create({
      data: {
        name: 'Alice Example',
        email: 'alice@example.com',
        passwordHash: 'hashed-password-placeholder',
      },
    });

    const fetched = await prisma.user.findUnique({
      where: { id: created.id },
    });

    expect(fetched).not.toBeNull();
    expect(fetched?.id).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(fetched?.email).toBe('alice@example.com');
    expect(fetched?.role).toBe(Role.USER);
    expect(fetched?.createdAt).toBeInstanceOf(Date);
    expect(fetched?.updatedAt).toBeInstanceOf(Date);
  });

  it('enforces unique email constraint on users', async () => {
    await prisma.user.create({
      data: {
        name: 'User One',
        email: 'duplicate@example.com',
        passwordHash: 'hash-1',
      },
    });

    await expect(
      prisma.user.create({
        data: {
          name: 'User Two',
          email: 'duplicate@example.com',
          passwordHash: 'hash-2',
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('creates and retrieves an event with decimal price and timezone-aware timestamp', async () => {
    const startsAt = new Date('2027-05-10T18:30:00.000Z');
    const created = await prisma.event.create({
      data: {
        eventCode: 'TEST-EVT-001',
        name: 'Test Concert',
        venue: 'Test Arena',
        category: 'Concert',
        startsAt,
        ticketPrice: new Prisma.Decimal('999.50'),
        seatsAvailable: 120,
      },
    });

    const fetched = await prisma.event.findUnique({
      where: { eventCode: 'TEST-EVT-001' },
    });

    expect(fetched).not.toBeNull();
    expect(fetched?.id).toBe(created.id);
    expect(fetched?.ticketPrice.toFixed(2)).toBe('999.50');
    expect(fetched?.startsAt.toISOString()).toBe(startsAt.toISOString());
    expect(fetched?.deletedAt).toBeNull();
  });

  it('enforces unique eventCode constraint on events', async () => {
    await prisma.event.create({
      data: {
        eventCode: 'TEST-DUP-001',
        name: 'First Event',
        venue: 'Hall A',
        category: 'Conference',
        startsAt: new Date('2027-06-01T10:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('499.00'),
        seatsAvailable: 50,
      },
    });

    await expect(
      prisma.event.create({
        data: {
          eventCode: 'TEST-DUP-001',
          name: 'Second Event',
          venue: 'Hall B',
          category: 'Conference',
          startsAt: new Date('2027-06-02T10:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('599.00'),
          seatsAvailable: 60,
        },
      }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('rejects negative seat availability via PostgreSQL CHECK constraint', async () => {
    await expect(
      prisma.event.create({
        data: {
          eventCode: 'TEST-NEG-SEATS',
          name: 'Invalid Seats Event',
          venue: 'Venue X',
          category: 'Workshop',
          startsAt: new Date('2027-06-10T10:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('100.00'),
          seatsAvailable: -1,
        },
      }),
    ).rejects.toThrow(/events_seats_available_non_negative/);
  });

  it('rejects negative ticket prices via PostgreSQL CHECK constraint', async () => {
    await expect(
      prisma.event.create({
        data: {
          eventCode: 'TEST-NEG-PRICE',
          name: 'Invalid Price Event',
          venue: 'Venue Y',
          category: 'Theatre',
          startsAt: new Date('2027-06-15T19:00:00.000Z'),
          ticketPrice: new Prisma.Decimal('-0.01'),
          seatsAvailable: 10,
        },
      }),
    ).rejects.toThrow(/events_ticket_price_non_negative/);
  });

  it('rejects invalid booking ticket quantities and negative booking amounts', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Booking User',
        email: 'booker@example.com',
        passwordHash: 'hash',
      },
    });

    const event = await prisma.event.create({
      data: {
        eventCode: 'TEST-BOOK-CHECK',
        name: 'Check Constraint Event',
        venue: 'Main Hall',
        category: 'Sports',
        startsAt: new Date('2027-07-01T15:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('250.00'),
        seatsAvailable: 40,
      },
    });

    await expect(
      prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: 0,
          unitPrice: new Prisma.Decimal('250.00'),
          totalPrice: new Prisma.Decimal('0.00'),
        },
      }),
    ).rejects.toThrow(/bookings_tickets_positive/);

    await expect(
      prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: -2,
          unitPrice: new Prisma.Decimal('250.00'),
          totalPrice: new Prisma.Decimal('500.00'),
        },
      }),
    ).rejects.toThrow(/bookings_tickets_positive/);

    await expect(
      prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: 1,
          unitPrice: new Prisma.Decimal('-1.00'),
          totalPrice: new Prisma.Decimal('250.00'),
        },
      }),
    ).rejects.toThrow(/bookings_unit_price_non_negative/);

    await expect(
      prisma.booking.create({
        data: {
          userId: user.id,
          eventId: event.id,
          tickets: 1,
          unitPrice: new Prisma.Decimal('250.00'),
          totalPrice: new Prisma.Decimal('-10.00'),
        },
      }),
    ).rejects.toThrow(/bookings_total_price_non_negative/);
  });

  it('links bookings with User and Event and restricts deleting referenced parents', async () => {
    const user = await prisma.user.create({
      data: {
        name: 'Relation User',
        email: 'relation@example.com',
        passwordHash: 'hash',
        role: Role.ADMIN,
      },
    });

    const event = await prisma.event.create({
      data: {
        eventCode: 'TEST-REL-001',
        name: 'Relation Event',
        venue: 'Grand Auditorium',
        category: 'Concert',
        startsAt: new Date('2027-08-20T18:00:00.000Z'),
        ticketPrice: new Prisma.Decimal('500.00'),
        seatsAvailable: 100,
      },
    });

    const booking = await prisma.booking.create({
      data: {
        userId: user.id,
        eventId: event.id,
        tickets: 3,
        unitPrice: new Prisma.Decimal('500.00'),
        totalPrice: new Prisma.Decimal('1500.00'),
      },
      include: {
        user: true,
        event: true,
      },
    });

    expect(booking.status).toBe(BookingStatus.CONFIRMED);
    expect(booking.cancelledAt).toBeNull();
    expect(booking.unitPrice.toFixed(2)).toBe('500.00');
    expect(booking.totalPrice.toFixed(2)).toBe('1500.00');
    expect(booking.user.id).toBe(user.id);
    expect(booking.event.id).toBe(event.id);

    const userWithBookings = await prisma.user.findUnique({
      where: { id: user.id },
      include: { bookings: true },
    });
    expect(userWithBookings?.bookings).toHaveLength(1);
    expect(userWithBookings?.bookings[0].id).toBe(booking.id);

    const eventWithBookings = await prisma.event.findUnique({
      where: { id: event.id },
      include: { bookings: true },
    });
    expect(eventWithBookings?.bookings).toHaveLength(1);
    expect(eventWithBookings?.bookings[0].id).toBe(booking.id);

    // Restrictive FK deletion policy preserves booking history
    await expect(
      prisma.user.delete({ where: { id: user.id } }),
    ).rejects.toMatchObject({
      code: 'P2003',
    });
    await expect(
      prisma.event.delete({ where: { id: event.id } }),
    ).rejects.toMatchObject({
      code: 'P2003',
    });
  });
});
