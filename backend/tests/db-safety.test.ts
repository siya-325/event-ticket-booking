import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  assertSafeTestEnvironment,
  verifyDevSeedDatabaseSafety,
  verifyTestDatabaseSafety,
  type DatabaseQueryable,
} from '../src/lib/db-safety';
import { prisma } from '../src/lib/prisma';

afterAll(async () => {
  await prisma.$disconnect();
});

function createMockQueryable(
  rows: Array<{ current_database: string; current_user: string }>,
): DatabaseQueryable {
  return {
    $queryRaw: vi
      .fn()
      .mockResolvedValue(rows) as unknown as DatabaseQueryable['$queryRaw'],
  };
}

describe('Database Safety Guard', () => {
  describe('assertSafeTestEnvironment', () => {
    it('rejects when NODE_ENV is not test', () => {
      expect(() =>
        assertSafeTestEnvironment({
          NODE_ENV: 'development',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).toThrow(/NODE_ENV/i);
    });

    it('rejects when DATABASE_URL is missing or invalid', () => {
      expect(() =>
        assertSafeTestEnvironment({
          NODE_ENV: 'test',
        }),
      ).toThrow(/DATABASE_URL/i);

      expect(() =>
        assertSafeTestEnvironment({
          NODE_ENV: 'test',
          DATABASE_URL: 'not-a-valid-url',
        }),
      ).toThrow(/DATABASE_URL/i);
    });

    it('rejects when DATABASE_URL targets the development database', () => {
      expect(() =>
        assertSafeTestEnvironment({
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_dev?schema=public',
        }),
      ).toThrow(/event_booking_test/);
    });

    it('rejects when DATABASE_URL uses an unexpected database username', () => {
      expect(() =>
        assertSafeTestEnvironment({
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_dev_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).toThrow(/event_test_user/);
    });

    it('accepts valid test environment configuration', () => {
      expect(
        assertSafeTestEnvironment({
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).toEqual({
        database: 'event_booking_test',
        username: 'event_test_user',
      });
    });
  });

  describe('verifyTestDatabaseSafety', () => {
    it('rejects when actual PostgreSQL current_database does not match event_booking_test', async () => {
      const mockClient = createMockQueryable([
        {
          current_database: 'event_booking_dev',
          current_user: 'event_test_user',
        },
      ]);

      await expect(
        verifyTestDatabaseSafety(mockClient, {
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).rejects.toThrow(/event_booking_test/);
    });

    it('rejects when actual PostgreSQL current_user does not match event_test_user', async () => {
      const mockClient = createMockQueryable([
        {
          current_database: 'event_booking_test',
          current_user: 'event_dev_user',
        },
      ]);

      await expect(
        verifyTestDatabaseSafety(mockClient, {
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).rejects.toThrow(/event_test_user/);
    });

    it('rejects when PostgreSQL returns no identity row', async () => {
      const mockClient = createMockQueryable([]);

      await expect(
        verifyTestDatabaseSafety(mockClient, {
          NODE_ENV: 'test',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).rejects.toThrow(/verify connected PostgreSQL/i);
    });

    it('succeeds against the live isolated test database connection', async () => {
      await expect(verifyTestDatabaseSafety(prisma)).resolves.toBeUndefined();
    });
  });

  describe('verifyDevSeedDatabaseSafety', () => {
    it('rejects seeding in production', async () => {
      const mockClient = createMockQueryable([
        {
          current_database: 'event_booking_dev',
          current_user: 'event_dev_user',
        },
      ]);

      await expect(
        verifyDevSeedDatabaseSafety(mockClient, {
          NODE_ENV: 'production',
          DATABASE_URL:
            'postgresql://event_dev_user:secret@localhost:5432/event_booking_dev?schema=public',
        }),
      ).rejects.toThrow(/production/i);
    });

    it('rejects seeding when DATABASE_URL targets the test database', async () => {
      const mockClient = createMockQueryable([
        {
          current_database: 'event_booking_test',
          current_user: 'event_test_user',
        },
      ]);

      await expect(
        verifyDevSeedDatabaseSafety(mockClient, {
          NODE_ENV: 'development',
          DATABASE_URL:
            'postgresql://event_test_user:secret@localhost:5432/event_booking_test?schema=public',
        }),
      ).rejects.toThrow(/event_booking_dev/);
    });
  });
});
