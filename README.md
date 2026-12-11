# Event Ticket Booking System

A full-stack Event Ticket Booking System built using Test-Driven Development (TDD).

## Tech Stack

- **Backend:** Node.js 24 LTS, Express.js, TypeScript, PostgreSQL 15, Prisma ORM, JWT, bcrypt, Zod
- **Frontend:** React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, Axios, Lucide React
- **Testing:** Vitest, Supertest, Vitest Coverage

## Project Structure

- `backend/` — Express + TypeScript API, Prisma schema/migrations, seed script, and Vitest/Supertest test suite
- `frontend/` — React + Vite + TypeScript client application
- `docs/` — Project documentation
- `prompts/` — Complete original AI conversation histories

## Prerequisites

- **Node.js:** v24 LTS (see `.nvmrc`)
- **PostgreSQL:** PostgreSQL 15 running locally on port `5432`
- **npm:** Included with Node.js 24 LTS

## Local Setup Instructions

### 1. Install Dependencies

Install dependencies independently for the backend and frontend packages:

```bash
cd backend
npm install

cd ../frontend
npm install
```

### 2. Create Isolated PostgreSQL Databases and Roles

Create dedicated non-superuser roles and isolated databases for development, Prisma shadow migrations, and automated testing. Replace `<DEV_DB_PASSWORD>` and `<TEST_DB_PASSWORD>` with securely generated passwords:

```sql
CREATE ROLE event_dev_user WITH LOGIN PASSWORD '<DEV_DB_PASSWORD>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;
CREATE ROLE event_test_user WITH LOGIN PASSWORD '<TEST_DB_PASSWORD>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION;

CREATE DATABASE event_booking_dev OWNER event_dev_user;
CREATE DATABASE event_booking_shadow OWNER event_dev_user;
CREATE DATABASE event_booking_test OWNER event_test_user;

REVOKE ALL ON DATABASE event_booking_dev FROM PUBLIC;
REVOKE ALL ON DATABASE event_booking_shadow FROM PUBLIC;
REVOKE ALL ON DATABASE event_booking_test FROM PUBLIC;

GRANT ALL ON DATABASE event_booking_dev TO event_dev_user;
GRANT ALL ON DATABASE event_booking_shadow TO event_dev_user;
GRANT ALL ON DATABASE event_booking_test TO event_test_user;
```

Restrict default `PUBLIC` schema permissions inside each database:

```bash
psql -h localhost -p 5432 -d event_booking_dev -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT ALL ON SCHEMA public TO event_dev_user;"
psql -h localhost -p 5432 -d event_booking_shadow -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT ALL ON SCHEMA public TO event_dev_user;"
psql -h localhost -p 5432 -d event_booking_test -c "REVOKE ALL ON SCHEMA public FROM PUBLIC; GRANT ALL ON SCHEMA public TO event_test_user;"
```

### 3. Configure Environment Files

Create `backend/.env` and `backend/.env.test` from their example templates:

```bash
cd backend
cp .env.example .env
cp .env.test.example .env.test
```

Update `backend/.env` with your local `event_dev_user` password (for both `DATABASE_URL` and `SHADOW_DATABASE_URL`) and a securely generated `JWT_SECRET` (at least 32 UTF-8 bytes; generate with `openssl rand -hex 32`).

Update `backend/.env.test` with your local `event_test_user` password (`DATABASE_URL`) and a separate test-only `JWT_SECRET` (also generated with `openssl rand -hex 32`).

> Minimum byte length alone does not guarantee adequate secret entropy—always use a cryptographically random secret and never commit `backend/.env` or `backend/.env.test` to version control.

### 4. Generate Prisma Client and Run Migrations

From the `backend/` directory:

```bash
# Generate the Prisma Client
npx prisma generate

# Apply migrations to the development database
npx prisma migrate dev

# Apply migrations to the isolated test database (using backend/.env.test)
set -a
. ./.env.test
set +a
npx prisma migrate deploy
```

You can inspect migration status for each environment with `npx prisma migrate status` (exporting `.env.test` first when checking the test database).

### 5. Seed Development Data

Populate the development database with the demonstration accounts and sample events:

```bash
cd backend
npm run db:seed
```

The seed script is idempotent and verifies that it is connected to `event_booking_dev` as `event_dev_user` (and not running in `production`) before inserting missing records.

### 6. Start the Applications

Run the backend and frontend development servers in separate terminals:

```bash
# Terminal 1 — Backend API (default port 4000)
cd backend
npm run dev

# Terminal 2 — Frontend Client (default port 5173)
cd frontend
npm run dev
```

### 7. Run Automated Tests and Coverage

From the `backend/` directory:

```bash
# Run all automated tests
npm test

# Run tests with coverage report
npm run test:coverage
```

Additional quality checks in `backend/`:

```bash
npm run build
npm run lint
npm run format:check
```

## Test Database Isolation

Automated tests are isolated from the development database through multiple independent safeguards:

1. **PostgreSQL Role & Database Separation:** `event_test_user` only has access to `event_booking_test` and cannot connect to `event_booking_dev`; `event_dev_user` only has access to `event_booking_dev` (and `event_booking_shadow`) and cannot connect to `event_booking_test`.
2. **Explicit Test Environment Loading:** `backend/tests/setup.ts` requires `backend/.env.test` to exist (with no fallback to `backend/.env`) and loads it with `override: true` before application modules initialize Prisma, preventing inherited shell variables from redirecting tests to the development database.
3. **Runtime Database Identity Guard:** Before writing or cleaning up test records, integration tests verify that `NODE_ENV` is `test`, `DATABASE_URL` targets `event_booking_test` as `event_test_user`, and PostgreSQL `SELECT current_database(), current_user` matches `event_booking_test` and `event_test_user`. Any mismatch immediately aborts execution.
4. **Sequential Execution & Safe Cleanup:** Vitest runs test files sequentially (`fileParallelism: false`), integration tests create their own fixtures without auto-seeding demo data, and cleanup deletes records in foreign-key order (`bookings`, then `events`, then `users`) before disconnecting Prisma.

## Demo Credentials

The following default demonstration credentials are provisioned in `event_booking_dev` when running `npm run db:seed`:

- **Administrator:**
  - **Email:** `admin@example.com`
  - **Password:** `Admin@12345`
- **Regular User:**
  - **Email:** `user@example.com`
  - **Password:** `User@12345`

Public user registration creates regular `USER` accounts only; the `ADMIN` account is provisioned exclusively through the development seed script. These credentials are intended exclusively for local demonstration and assessment purposes.

### Optional Credential Overrides

If you define `DEMO_ADMIN_NAME`, `DEMO_ADMIN_EMAIL`, `DEMO_ADMIN_PASSWORD`, `DEMO_USER_NAME`, `DEMO_USER_EMAIL`, or `DEMO_USER_PASSWORD` in your environment before running `npm run db:seed`, the seed script uses those override values instead of the documented defaults above when creating missing demo accounts.

## Authentication & Authorization API

All authentication endpoints return a consistent JSON envelope (`{ success: true, message, data }` or `{ success: false, error: { code, message, details? } }`):

- `POST /api/auth/register` — Public. Registers a regular `USER` account (`name`, `email`, `password`), hashes passwords with `bcrypt` (10 rounds), enforces bcrypt's 72 UTF-8 byte password limit without trimming passwords, rejects unsupported fields such as `role`, and returns HTTP `201` with `{ user, token }`.
- `POST /api/auth/login` — Public. Authenticates both `USER` and `ADMIN` accounts (`email`, `password`) and returns HTTP `200` with `{ user, token }`, or `401 INVALID_CREDENTIALS` with `"Invalid email or password."` for both invalid passwords and nonexistent emails.
- `GET /api/auth/me` — Authenticated (`Authorization: Bearer <token>`). Verifies the `HS256` JWT, reloads the user from PostgreSQL (source of truth for `role`), and returns HTTP `200` with `{ user }`.

### Architectural Decisions & Security Trade-Offs

- **JWT Configuration:** Tokens are signed and verified exclusively with `HS256`, carry only the user UUID (`sub`) and expiration (`exp`, default `24h`), and require a validated `JWT_SECRET` (`>= 32` UTF-8 bytes, non-placeholder) before the server accepts requests.
- **Token Storage (`sessionStorage` + Bearer Header):** In the upcoming frontend phase, JWT access tokens will be stored in browser `sessionStorage` and sent in the `Authorization: Bearer <token>` header. Compared to `localStorage`, `sessionStorage` limits token persistence to the active browser tab/session; compared to `HttpOnly` cookies, it keeps the API stateless and avoids CSRF complexity for this assessment, with the trade-off that JavaScript-accessible storage relies on XSS hygiene.
- **XSS Baseline Scope:** The frontend will rely on React's default JSX escaping and avoid unsafe HTML injection (`dangerouslySetInnerHTML`). Comprehensive browser security hardening (CSP, `HttpOnly` cookie sessions, token blacklists, and refresh token rotation) is intentionally outside the assessment scope.

## My AI Usage

_To be updated as development progresses._
