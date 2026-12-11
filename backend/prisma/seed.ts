import 'dotenv/config';
import bcrypt from 'bcrypt';
import { Prisma, Role } from '@prisma/client';
import { verifyDevSeedDatabaseSafety } from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';

const BCRYPT_SALT_ROUNDS = 10;
const DAY_IN_MS = 24 * 60 * 60 * 1000;

interface SeedUserInput {
  name: string;
  email: string;
  password: string;
  role: Role;
}

interface SeedEventInput {
  eventCode: string;
  name: string;
  venue: string;
  category: string;
  daysFromNow: number;
  ticketPrice: string;
  seatsAvailable: number;
}

function getDemoUsers(): SeedUserInput[] {
  return [
    {
      name: process.env.DEMO_ADMIN_NAME || 'Demo Admin',
      email: process.env.DEMO_ADMIN_EMAIL || 'admin@example.com',
      password: process.env.DEMO_ADMIN_PASSWORD || 'Admin@12345',
      role: Role.ADMIN,
    },
    {
      name: process.env.DEMO_USER_NAME || 'Demo User',
      email: process.env.DEMO_USER_EMAIL || 'user@example.com',
      password: process.env.DEMO_USER_PASSWORD || 'User@12345',
      role: Role.USER,
    },
  ];
}

const DEMO_EVENTS: SeedEventInput[] = [
  {
    eventCode: 'EVT-001',
    name: 'Indie Music Festival',
    venue: 'Horizon Open Air Amphitheatre',
    category: 'Concert',
    daysFromNow: 7,
    ticketPrice: '999.00',
    seatsAvailable: 150,
  },
  {
    eventCode: 'EVT-002',
    name: 'Future Tech Summit',
    venue: 'Grand Civic Convention Centre',
    category: 'Conference',
    daysFromNow: 14,
    ticketPrice: '1499.00',
    seatsAvailable: 200,
  },
  {
    eventCode: 'EVT-003',
    name: 'City Cricket League',
    venue: 'Metro Cricket Stadium',
    category: 'Sports',
    daysFromNow: 21,
    ticketPrice: '499.00',
    seatsAvailable: 300,
  },
  {
    eventCode: 'EVT-004',
    name: 'The Comedy Night',
    venue: 'Royal Playhouse Theatre',
    category: 'Theatre',
    daysFromNow: 28,
    ticketPrice: '699.00',
    seatsAvailable: 80,
  },
  {
    eventCode: 'EVT-005',
    name: 'Creative Photography Workshop',
    venue: 'Artisan Studio Loft',
    category: 'Workshop',
    daysFromNow: 35,
    ticketPrice: '1299.00',
    seatsAvailable: 25,
  },
  {
    eventCode: 'EVT-006',
    name: 'Acoustic Evenings',
    venue: 'Lakeside Music Pavilion',
    category: 'Concert',
    daysFromNow: 42,
    ticketPrice: '599.00',
    seatsAvailable: 45,
  },
  {
    eventCode: 'EVT-007',
    name: 'Startup Connect',
    venue: 'Innovation Hub Auditorium',
    category: 'Conference',
    daysFromNow: 49,
    ticketPrice: '799.00',
    seatsAvailable: 0,
  },
  {
    eventCode: 'EVT-008',
    name: 'Design Masterclass',
    venue: 'Foundry Design Lab',
    category: 'Workshop',
    daysFromNow: -10,
    ticketPrice: '899.00',
    seatsAvailable: 30,
  },
];

function computeStartsAt(baseDate: Date, daysFromNow: number): Date {
  const target = new Date(baseDate.getTime() + daysFromNow * DAY_IN_MS);
  target.setUTCHours(18, 0, 0, 0);
  return target;
}

async function seedUsers(): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  for (const userInput of getDemoUsers()) {
    const existing = await prisma.user.findUnique({
      where: { email: userInput.email },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    const passwordHash = await bcrypt.hash(
      userInput.password,
      BCRYPT_SALT_ROUNDS,
    );
    await prisma.user.create({
      data: {
        name: userInput.name,
        email: userInput.email,
        passwordHash,
        role: userInput.role,
      },
    });
    created += 1;
  }

  return { created, skipped };
}

async function seedEvents(
  baseDate: Date,
): Promise<{ created: number; skipped: number }> {
  let created = 0;
  let skipped = 0;

  for (const eventInput of DEMO_EVENTS) {
    const existing = await prisma.event.findUnique({
      where: { eventCode: eventInput.eventCode },
      select: { id: true },
    });

    if (existing) {
      skipped += 1;
      continue;
    }

    await prisma.event.create({
      data: {
        eventCode: eventInput.eventCode,
        name: eventInput.name,
        venue: eventInput.venue,
        category: eventInput.category,
        startsAt: computeStartsAt(baseDate, eventInput.daysFromNow),
        ticketPrice: new Prisma.Decimal(eventInput.ticketPrice),
        seatsAvailable: eventInput.seatsAvailable,
      },
    });
    created += 1;
  }

  return { created, skipped };
}

async function main(): Promise<void> {
  await verifyDevSeedDatabaseSafety(prisma);

  const now = new Date();
  const userSummary = await seedUsers();
  const eventSummary = await seedEvents(now);

  const [totalUsers, totalEvents, totalBookings] = await Promise.all([
    prisma.user.count(),
    prisma.event.count(),
    prisma.booking.count(),
  ]);

  console.log(
    `Seed completed: users(created=${userSummary.created}, skipped=${userSummary.skipped}, total=${totalUsers}), events(created=${eventSummary.created}, skipped=${eventSummary.skipped}, total=${totalEvents}), bookings(total=${totalBookings})`,
  );
}

main()
  .catch((error: unknown) => {
    console.error('Database seed failed:', error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
