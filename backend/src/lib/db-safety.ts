export const EXPECTED_TEST_DATABASE = 'event_booking_test';
export const EXPECTED_TEST_USER = 'event_test_user';
export const EXPECTED_DEV_DATABASE = 'event_booking_dev';
export const EXPECTED_DEV_USER = 'event_dev_user';

export interface DatabaseIdentityRow {
  current_database: string;
  current_user: string;
}

export interface DatabaseQueryable {
  $queryRaw<T = unknown>(
    query: TemplateStringsArray,
    ...values: unknown[]
  ): Promise<T>;
}

export interface DatabaseTarget {
  database: string;
  username: string;
}

/**
 * Extracts and validates the target database name and username from a PostgreSQL URL.
 */
export function parseDatabaseTarget(
  databaseUrl: string | undefined,
): DatabaseTarget {
  if (!databaseUrl || !databaseUrl.trim()) {
    throw new Error('DATABASE_URL is missing or empty.');
  }

  let parsed: URL;
  try {
    parsed = new URL(databaseUrl);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL connection URL.');
  }

  if (parsed.protocol !== 'postgresql:' && parsed.protocol !== 'postgres:') {
    throw new Error(
      `DATABASE_URL must use postgresql:// protocol (received ${parsed.protocol}).`,
    );
  }

  const database = parsed.pathname.replace(/^\//, '');
  const username = decodeURIComponent(parsed.username);

  if (!database) {
    throw new Error('DATABASE_URL must specify a target database name.');
  }

  if (!username) {
    throw new Error('DATABASE_URL must specify a database username.');
  }

  return { database, username };
}

function assertExpectedTarget(
  databaseUrl: string | undefined,
  expectedDatabase: string,
  expectedUsername: string,
): DatabaseTarget {
  const target = parseDatabaseTarget(databaseUrl);

  if (target.database !== expectedDatabase) {
    throw new Error(
      `Unsafe database target: expected "${expectedDatabase}", got "${target.database}".`,
    );
  }

  if (target.username !== expectedUsername) {
    throw new Error(
      `Unsafe database user: expected "${expectedUsername}", got "${target.username}".`,
    );
  }

  return target;
}

async function assertConnectedIdentity(
  client: DatabaseQueryable,
  expectedDatabase: string,
  expectedUsername: string,
): Promise<void> {
  const rows = await client.$queryRaw<DatabaseIdentityRow[]>`
    SELECT current_database(), current_user
  `;

  const identity = rows[0];
  if (!identity) {
    throw new Error(
      'Unable to verify connected PostgreSQL database and user identity.',
    );
  }

  if (identity.current_database !== expectedDatabase) {
    throw new Error(
      `Connected PostgreSQL database mismatch: expected "${expectedDatabase}", got "${identity.current_database}".`,
    );
  }

  if (identity.current_user !== expectedUsername) {
    throw new Error(
      `Connected PostgreSQL user mismatch: expected "${expectedUsername}", got "${identity.current_user}".`,
    );
  }
}

/**
 * Verifies environment configuration before any test module interacts with PostgreSQL.
 */
export function assertSafeTestEnvironment(
  env: NodeJS.ProcessEnv = process.env,
): DatabaseTarget {
  if (env.NODE_ENV !== 'test') {
    throw new Error(
      `Unsafe NODE_ENV for tests: expected "test", got "${env.NODE_ENV ?? ''}".`,
    );
  }

  return assertExpectedTarget(
    env.DATABASE_URL,
    EXPECTED_TEST_DATABASE,
    EXPECTED_TEST_USER,
  );
}

/**
 * Verifies both environment config and live PostgreSQL session identity for test runs.
 */
export async function verifyTestDatabaseSafety(
  client: DatabaseQueryable,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const expected = assertSafeTestEnvironment(env);
  await assertConnectedIdentity(client, expected.database, expected.username);
}

/**
 * Verifies both environment config and live PostgreSQL session identity before dev seeding.
 */
export async function verifyDevSeedDatabaseSafety(
  client: DatabaseQueryable,
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error('Development seed script must never run in production.');
  }

  const expected = assertExpectedTarget(
    env.DATABASE_URL,
    EXPECTED_DEV_DATABASE,
    EXPECTED_DEV_USER,
  );
  await assertConnectedIdentity(client, expected.database, expected.username);
}
