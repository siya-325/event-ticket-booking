# Event Ticket Booking System

A full-stack Event Ticket Booking System (**Evently**) built with Node.js, Express, TypeScript, PostgreSQL, Prisma ORM, React, and Vite using Test-Driven Development (TDD).

## Completed Functionality

- **Authentication & Role-Based Access Control:** User registration (`USER`), login (`USER` and `ADMIN`), `bcrypt` password hashing, `HS256` JWT issuance and verification, PostgreSQL-backed session restoration (`GET /api/auth/me`), and route guards (`ProtectedRoute`, `AdminRoute`, `GuestRoute`).
- **Event Discovery, Search & Filtering:** Upcoming non-deleted event listing, 300ms debounced name search, dynamic case-insensitively deduplicated categories, inclusive local calendar-date filtering (`startDate` / `endBefore`), price bounds, draft vs. applied filter state (`Reset filters` vs. `Clear all`), and active filter chips.
- **Transactional Ticket Booking & Concurrency Safety:** Atomic ticket booking inside `prisma.$transaction` with PostgreSQL `FOR UPDATE` row locking, exact `Prisma.Decimal` / `BigInt` minor-unit arithmetic, historical `unitPrice` / `totalPrice` snapshots, `409 INSUFFICIENT_SEATS` availability refresh, and ambiguous failure recovery.
- **Booking History & Full-Booking Cancellation:** Authenticated booking history (`GET /api/bookings/me`), local status tabs (`All bookings`, `Upcoming`, `Past`, `Cancelled`), atomic full-booking cancellation (`POST /api/bookings/:id/cancel`) with seat restoration, and soft-deleted/past-event awareness.
- **Administrator Event Management:** Upcoming and past non-deleted event management (`includePast=true`), summary counts, event creation with auto-generated editable `EVT-XXX` codes, partial editing and past-event rescheduling, incremental seat addition (`POST /api/events/:id/add-seats`), and active-booking-guarded soft deletion (`DELETE /api/events/:id`).

## Tech Stack

- **Backend:** Node.js 24 LTS, Express.js, TypeScript, PostgreSQL 15, Prisma ORM, JWT, bcrypt, Zod
- **Frontend:** React, Vite, TypeScript, Tailwind CSS, shadcn/ui, React Router, Axios, Lucide React
- **Testing:** Vitest, Supertest, Vitest Coverage

## Project Structure

- `backend/` — Express + TypeScript API, Prisma schema/migrations, seed script, and Vitest/Supertest test suite
- `frontend/` — React + Vite + TypeScript client application and Vitest/Testing Library suite
- `docs/` — Project documentation:
  - `docs/api-contracts.md` — Verified backend API contracts
  - `docs/test-report.md` — Final test execution, coverage, concurrency, and rollback report
  - `docs/screenshots/` — Application screenshots directory (pending manual captures)
- `prompts/` — AI conversation history archive and manifest (`prompts/README.md`, `prompts/antigravity/`, `prompts/chatgpt/`)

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

Update `backend/.env` with your local `event_dev_user` password (for both `DATABASE_URL` and `SHADOW_DATABASE_URL`), `CORS_ORIGIN=http://localhost:5173`, and a securely generated `JWT_SECRET` (at least 32 UTF-8 bytes; generate with `openssl rand -hex 32`).

Update `backend/.env.test` with your local `event_test_user` password (`DATABASE_URL`), `CORS_ORIGIN=http://localhost:5173`, and a separate test-only `JWT_SECRET` (also generated with `openssl rand -hex 32`).

For the frontend, copy `frontend/.env.example` to `frontend/.env` if customizing the API URL:

```bash
cd frontend
cp .env.example .env
```

`frontend/.env.example` defines `VITE_API_BASE_URL=http://localhost:4000/api` (public client-side configuration). Never place `JWT_SECRET`, database credentials, or backend secrets in any `VITE_*` variable.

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

From the `frontend/` directory:

```bash
# Run frontend automated component and unit tests (deterministic Asia/Kolkata timezone)
npm test

# Run frontend tests in watch mode (deterministic Asia/Kolkata timezone)
npm run test:watch

# Run frontend tests with coverage report (deterministic Asia/Kolkata timezone)
npm run test:coverage

# Run daylight-saving regression tests (explicitly configured America/New_York timezone)
npm run test:dst

# Cross-timezone verification examples (primary suite remains fixed to Asia/Kolkata)
TZ=UTC npm test
TZ=America/New_York npm test

# Type-check and build production bundle
npm run build

# Lint and check formatting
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
- **Token Storage (`sessionStorage` + Bearer Header):** JWT access tokens are stored in browser `sessionStorage` and sent in the `Authorization: Bearer <token>` header. Compared to `localStorage`, `sessionStorage` limits token persistence to the active browser tab/session; compared to `HttpOnly` cookies, it keeps the API stateless and avoids CSRF complexity for this assessment, with the trade-off that JavaScript-accessible storage relies on XSS hygiene.
- **XSS Baseline Scope:** The frontend relies on React's default JSX escaping and avoids unsafe HTML injection (`dangerouslySetInnerHTML`). Comprehensive browser security hardening (CSP, `HttpOnly` cookie sessions, token blacklists, and refresh token rotation) is intentionally outside the assessment scope.

## Event Management & Search API

All `/api/events` endpoints require a valid `Authorization: Bearer <token>` header (`authenticate` middleware). Administrative mutations and historical queries additionally enforce the `ADMIN` role on the backend (`requireAdmin` middleware).

### Implemented Endpoints

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `POST` | `/api/events` | `ADMIN` only | Create a new upcoming event (returns HTTP `201`) |
| `GET` | `/api/events` | `USER` or `ADMIN` | List upcoming non-deleted events sorted by `startsAt` asc, `id` asc |
| `GET` | `/api/events/search` | `USER` or `ADMIN` | Search and filter non-deleted events using `AND` semantics |
| `PUT` | `/api/events/:id` | `ADMIN` only | Partially update an existing non-deleted event |
| `DELETE` | `/api/events/:id` | `ADMIN` only | Soft-delete an event via `deletedAt` |

### Event Creation (`POST /api/events`)

Example request body:

```json
{
  "eventCode": "EVT-009",
  "name": "Ahmedabad Music Festival",
  "venue": "Riverfront Event Centre, Ahmedabad",
  "category": "Concert",
  "startsAt": "2027-02-20T18:00:00+05:30",
  "ticketPrice": 999.50,
  "seatsAvailable": 150
}
```

- **Event Code Normalization & Uniqueness:** `eventCode` values are trimmed and uppercased before persistence (e.g., `evt-009` → `EVT-009`) and must remain unique across all events, including soft-deleted records (`409 EVENT_CODE_ALREADY_EXISTS`).
- **Monetary & Free Event Support:** `ticketPrice` accepts non-negative finite JSON numbers up to `Decimal(10, 2)` (including `0` for free events) and is consistently serialized as a two-decimal string (e.g., `"999.50"`, `"0.00"`).
- **Sold-Out Visibility:** Upcoming events with `seatsAvailable: 0` can be created and remain visible in listing and search results so clients can display a sold-out state.
- **Start Time Rules:** `startsAt` requires an ISO 8601 datetime with an explicit timezone (`Z` or `±HH:MM`) strictly in the future (`400 INVALID_EVENT_DATE` otherwise), and all API responses serialize timestamps in ISO 8601 UTC.

### Listing & Search (`GET /api/events` and `GET /api/events/search`)

- **Default Visibility:** By default, both endpoints return only non-deleted upcoming events (`startsAt > now`) sorted deterministically by `startsAt` ascending, then `id` ascending, with `{ events, total }`. Pagination is intentionally omitted for this assessment scope (a potential future improvement).
- **Supported Search Parameters (`GET /api/events/search`):**
  - `name` — Case-insensitive partial match (literal matching; SQL `LIKE` wildcards `%`, `_`, and `\` are escaped).
  - `venue` — Case-insensitive partial match (literal matching).
  - `category` — Case-insensitive exact match (literal matching).
  - `startDate` — Inclusive lower boundary (`YYYY-MM-DD` UTC calendar date or timezone-aware ISO 8601 timestamp).
  - `endDate` — Inclusive ending boundary (`YYYY-MM-DD` UTC calendar date or inclusive timezone-aware ISO 8601 timestamp). Cannot be combined with `endBefore`.
  - `endBefore` — Exclusive upper timestamp boundary (timezone-aware ISO 8601 timestamp). Cannot be combined with `endDate`.
  - `minPrice`, `maxPrice` — Inclusive non-negative `Decimal(10, 2)` price bounds (`0` supported).
  - `includePast` — Optional boolean (`"true"` or `"false"`). Only `ADMIN` users may request `includePast=true` (`403 FORBIDDEN` for regular users); when enabled, past and upcoming non-deleted events are returned while still respecting supplied search filters and excluding soft-deleted events.
- **Combined Filters:** All supplied search parameters are combined with `AND` logic.
- **Date Range & Timezone Strategy:**
  - Date-only `YYYY-MM-DD` inputs are interpreted as UTC calendar dates: `startDate=YYYY-MM-DD` maps to `>= YYYY-MM-DDT00:00:00.000Z`, and `endDate=YYYY-MM-DD` maps to `< (YYYY-MM-DD + 1 day)T00:00:00.000Z` (exclusive next-day midnight) so the entire selected ending day is included without `23:59:59` precision gaps.
  - The frontend converts the start date's local midnight into UTC (`startDate`) and the day following the end date's local midnight into UTC (`endBefore`), allowing the backend to compare absolute timestamps cleanly across timezones.
  - Unless an administrator passes `includePast=true`, supplied date ranges never override the default `startsAt > now` upcoming-only filter.

### Partial Updates (`PUT /api/events/:id`)

- **Intentional Partial `PUT` Semantics:** Although `PUT` often denotes full replacement, `PUT /api/events/:id` intentionally accepts partial updates containing one or more editable fields (`eventCode`, `name`, `venue`, `category`, `startsAt`, `ticketPrice`) and preserves unspecified fields.
- **Seat Inventory Restriction:** `seatsAvailable` is rejected on `PUT /api/events/:id`. Dedicated administrative seat additions are implemented via `POST /api/events/:id/add-seats`.
- **Rescheduling & Past Event Rules:** Changing `startsAt` to a new timestamp requires a strictly future time (`400 INVALID_EVENT_DATE`), while editing descriptive fields (or submitting an unchanged `startsAt`) on a past event is permitted. Rescheduling an event with existing confirmed bookings is allowed without altering booking quantities or statuses.
- **Price Isolation:** Updating `ticketPrice` affects only future bookings; existing booking `unitPrice` and `totalPrice` snapshots remain unchanged.

### Soft Deletion (`DELETE /api/events/:id`)

- Sets `deletedAt` to the current timestamp without physically deleting the event or any historical booking records.
- Soft-deleted events are excluded from normal listing, search, and `includePast=true` administrator queries, cannot be updated or deleted again (`404 EVENT_NOT_FOUND`), and retain their `eventCode` reservation so deleted codes cannot be reused.
- Deleting an upcoming event with `CONFIRMED` bookings is rejected with `409 EVENT_HAS_ACTIVE_BOOKINGS`. Upcoming events with only `CANCELLED` bookings and past events with historical bookings can be soft-deleted while keeping booking records intact.

### Transaction & Concurrency Strategy

- `PUT /api/events/:id`, `DELETE /api/events/:id`, `POST /api/events/:id/book`, `POST /api/events/:id/add-seats`, and `POST /api/bookings/:id/cancel` run inside `prisma.$transaction` and acquire the shared PostgreSQL row-level `SELECT ... FOR UPDATE` lock on the `events` row (`backend/src/lib/event-lock.ts`) before validating state, checking active bookings, or applying mutations.
- **Shared Locking Order:** Booking cancellation (`POST /api/bookings/:id/cancel`) acquires the same `events` row lock before re-checking booking/event state, updating the `Booking` record, or restoring seats, preventing deadlocks and lost updates against concurrent bookings, seat additions, updates, or soft deletions.

## Ticket Booking & Seat Addition API (Phase 4A)

### Implemented Endpoints

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `POST` | `/api/events/:id/book` | `USER` or `ADMIN` | Book tickets for an upcoming event in a locked transaction (HTTP `201`) |
| `POST` | `/api/events/:id/add-seats` | `ADMIN` only | Add seats to an upcoming event within PostgreSQL `INT4` capacity bounds (HTTP `200`) |

### Ticket Booking (`POST /api/events/:id/book`)

Example request body:

```json
{
  "tickets": 2
}
```

Example HTTP `201` response:

```json
{
  "success": true,
  "message": "Booking confirmed successfully.",
  "data": {
    "booking": {
      "id": "booking-uuid",
      "userId": "user-uuid",
      "eventId": "event-uuid",
      "tickets": 2,
      "unitPrice": "999.50",
      "totalPrice": "1999.00",
      "status": "CONFIRMED",
      "bookedAt": "2027-01-01T10:00:00.000Z",
      "cancelledAt": null
    },
    "seatsAvailable": 148
  }
}
```

- **Authentication & Ownership:** Requires a valid `Authorization: Bearer <token>` header. Both `USER` and `ADMIN` roles may book tickets; `userId` is derived strictly from the authenticated token, and unsupported body fields (such as `userId`, `eventId`, `unitPrice`, `totalPrice`, `status`, `bookedAt`, `cancelledAt`, or `seatsAvailable`) are rejected with `400 VALIDATION_ERROR`.
- **Ticket Quantity Validation:** Strict Zod validation requires `tickets` to be a finite whole JSON number from `1` to `2147483647` (PostgreSQL `INT4` maximum). Missing values, `0`, negative numbers, fractions, numeric strings, booleans, `null`, arrays, and objects are rejected with `400 VALIDATION_ERROR`. Event `:id` must be a valid UUID.
- **Event Booking Eligibility:** Booking requires the event to exist and not be soft-deleted (`404 EVENT_NOT_FOUND`), to start strictly in the future (`startsAt > now` evaluated after acquiring the event row lock; past or exact-start-instant requests return `409 EVENT_ALREADY_STARTED`), and to have sufficient available seats (`409 INSUFFICIENT_SEATS`). Free events (`ticketPrice: "0.00"`) and booking all remaining seats (`seatsAvailable` becoming `0`) are permitted.
- **Exact Decimal Arithmetic & Historical Price Snapshots:** Totals are computed inside the transaction using `Prisma.Decimal` (`unitPrice.mul(tickets)`) from the locked event's `ticketPrice` without floating-point conversion, serialized as two-decimal strings, and validated against the `Decimal(18, 2)` maximum (`9999999999999999.99`, returning `400 BOOKING_TOTAL_LIMIT_EXCEEDED` before inventory changes). Subsequent updates to `event.ticketPrice` never alter existing booking snapshots.
- **Repeated Intentional Bookings & Idempotency Scope:** Repeated requests by the same user for the same event intentionally create independent `CONFIRMED` bookings. Full request-idempotency-key infrastructure is outside the assessment scope; the frontend disables duplicate submissions while a booking request is pending.
- **Non-Negative Inventory & Rollback Guarantees:** Seat safety is enforced by three independent layers: strict request validation, transactional `FOR UPDATE` row locking combined with an atomic conditional decrement (`seatsAvailable >= tickets`), and the PostgreSQL `events_seats_available_non_negative` (`seats_available >= 0`) `CHECK` constraint. Both the seat decrement and booking insert run inside one `prisma.$transaction`, so any persistence failure rolls back the seat deduction completely.

### Administrative Seat Addition (`POST /api/events/:id/add-seats`)

Example request body:

```json
{
  "seats": 50
}
```

Example HTTP `200` response:

```json
{
  "success": true,
  "message": "Seats added successfully.",
  "data": {
    "eventId": "event-uuid",
    "seatsAdded": 50,
    "seatsAvailable": 150
  }
}
```

- **Authorization & Validation:** Enforces `authenticate` (`401 UNAUTHORIZED`) and `requireAdmin` (`403 FORBIDDEN` for regular users). Strictly validates `:id` as a UUID and `seats` as a finite whole JSON number from `1` to `2147483647` with no extra fields (`400 VALIDATION_ERROR`).
- **Eligibility & Integer Capacity Limits:** Rejects nonexistent or soft-deleted events (`404 EVENT_NOT_FOUND`) and events whose `startsAt <= now` (`409 EVENT_ALREADY_STARTED`). Sold-out upcoming events can receive additional seats, and existing booking records remain untouched. Inside the locked transaction, exact integer arithmetic ensures `seatsAvailable + confirmedTickets + seats <= 2147483647` (excluding `CANCELLED` bookings) to protect PostgreSQL `INT4` bounds and subsequent booking cancellations (`409 SEAT_CAPACITY_LIMIT_EXCEEDED`).

### Concurrent Booking & Locking Behaviour

- **Shared Event-Row Locking Order:** Event updates, soft deletion, ticket booking, seat addition, and booking cancellation all acquire `SELECT id FROM events WHERE id = $1::uuid FOR UPDATE` at the start of their transaction. Concurrent requests targeting the same event serialize cleanly in PostgreSQL and observe the latest committed event state once they acquire the lock; when two requests arrive concurrently, PostgreSQL may grant the lock to either request first.
- **Verified Concurrency Test Results (`backend/tests/bookings-concurrency.test.ts`):** All 12 real PostgreSQL Phase 4A concurrency integration tests pass against `event_booking_test` (with `final seatsAvailable + total confirmed tickets = initial capacity + seats added` verified across inventory scenarios and zero negative availability or overbooking):
  - Concurrent overbooking (2 users × 2 tickets on 3 seats): 1 HTTP `201`, 1 HTTP `409 INSUFFICIENT_SEATS`, final `seatsAvailable = 1`.
  - Compatible concurrent bookings (2 users × 2 tickets on 4 seats): both HTTP `201`, final `seatsAvailable = 0`.
  - Last-seat contention (2 users × 1 ticket on 1 seat): 1 HTTP `201`, 1 HTTP `409 INSUFFICIENT_SEATS`, final `seatsAvailable = 0`.
  - Sold-out contention (4 concurrent requests on 0 seats): all HTTP `409 INSUFFICIENT_SEATS`, 0 bookings.
  - High contention (10 concurrent 1-ticket requests on 5 seats): exactly 5 HTTP `201`, 5 HTTP `409 INSUFFICIENT_SEATS`, 0 HTTP `500`s, final `seatsAvailable = 0`.
  - Booking (`2` seats) vs. seat addition (`+5` seats) on 3 initial seats: both succeed, final `seatsAvailable = 6`.
  - Concurrent seat additions (`+5` and `+7` on 10 initial seats): both succeed, final `seatsAvailable = 22`.
  - Booking vs. event soft deletion: mutually exclusive (`201` + `409 EVENT_HAS_ACTIVE_BOOKINGS`, or `200` + `404 EVENT_NOT_FOUND`).
  - Booking vs. price update (`500.00` → `750.00`): both succeed with an internally consistent snapshot (`500.00`/`1000.00` or `750.00`/`1500.00`).
  - Deterministic PostgreSQL lock contention (`pg_stat_activity` + `pg_blocking_pids`): verified competing bookings block on the held `FOR UPDATE` row lock, resume with the latest committed state upon release, and reject if the event becomes ineligible (insufficient seats, soft-deleted, or reaches its start time) while waiting.

## Booking History & Cancellation API (Phase 4B)

### Implemented Endpoints

| Method | Endpoint | Authorization | Description |
|---|---|---|---|
| `GET` | `/api/bookings/me` | `USER` or `ADMIN` | List the authenticated user's complete booking history (`HTTP 200`) |
| `POST` | `/api/bookings/:id/cancel` | Booking owner (`USER` or `ADMIN`) | Cancel an eligible confirmed booking and restore its seats atomically (`HTTP 200`) |

### Booking History (`GET /api/bookings/me`)

Example HTTP `200` response:

```json
{
  "success": true,
  "message": "Bookings retrieved successfully.",
  "data": {
    "bookings": [
      {
        "id": "booking-uuid",
        "userId": "user-uuid",
        "eventId": "event-uuid",
        "tickets": 2,
        "unitPrice": "999.50",
        "totalPrice": "1999.00",
        "status": "CONFIRMED",
        "bookedAt": "2026-12-12T10:00:00.000Z",
        "cancelledAt": null,
        "canCancel": true,
        "event": {
          "id": "event-uuid",
          "eventCode": "EVT-001",
          "name": "Indie Music Festival",
          "venue": "Ahmedabad",
          "category": "Concert",
          "startsAt": "2027-02-20T12:30:00.000Z",
          "deletedAt": null
        }
      }
    ],
    "total": 1
  }
}
```

- **Strict Ownership & Query Validation:** Derives `userId` strictly from the authenticated JWT user (`req.user.id`), returns only that user's bookings (for both regular `USER` and `ADMIN` accounts), and rejects unsupported query parameters (such as `?userId=...`) with `400 VALIDATION_ERROR`.
- **Complete Historical Visibility & Snapshots:** Returns confirmed and cancelled bookings across upcoming, past, and soft-deleted events sorted deterministically newest-first (`bookedAt` descending, `id` descending), preserving historical `unitPrice` and `totalPrice` snapshots as two-decimal strings and excluding sensitive user fields such as `passwordHash`.
- **Cancellation Eligibility (`canCancel`):** Computed consistently against the current timestamp as `status === "CONFIRMED" && event.deletedAt === null && event.startsAt > now`.

### Booking Cancellation (`POST /api/bookings/:id/cancel`)

No request body is required (accepts an absent body or `{}`).

Example HTTP `200` response:

```json
{
  "success": true,
  "message": "Booking cancelled successfully.",
  "data": {
    "booking": {
      "id": "booking-uuid",
      "userId": "user-uuid",
      "eventId": "event-uuid",
      "tickets": 2,
      "unitPrice": "999.50",
      "totalPrice": "1999.00",
      "status": "CANCELLED",
      "bookedAt": "2026-12-12T10:00:00.000Z",
      "cancelledAt": "2026-12-12T11:00:00.000Z"
    },
    "seatsAvailable": 150
  }
}
```

- **Full-Booking Cancellation Only:** Cancels the entire `CONFIRMED` booking and restores the exact stored `booking.tickets` quantity; partial cancellation, physical booking deletion, and replacement booking records are not supported.
- **Input & Ownership Enforcement:** Accepts an absent request body or `{}` and rejects unsupported body fields, non-object bodies, unsupported query parameters, or invalid booking UUIDs with `400 VALIDATION_ERROR`. Returns `404 BOOKING_NOT_FOUND` for nonexistent bookings and `403 FORBIDDEN` when another user—including an `ADMIN`—attempts to cancel a booking they do not own.
- **Business Rules & Error Codes:** Inside the event-locked PostgreSQL transaction, rejects already-cancelled bookings (`409 BOOKING_ALREADY_CANCELLED`), bookings for soft-deleted or unavailable events (`409 EVENT_UNAVAILABLE`), events whose `startsAt <= now` (`409 EVENT_ALREADY_STARTED`), and defensive `INT4` overflow restorations (`409 SEAT_CAPACITY_LIMIT_EXCEEDED`). Same-day cancellation before `startsAt` and free-event booking cancellation are permitted.
- **Rescheduling Consequence:** Because both `canCancel` and `POST /api/bookings/:id/cancel` evaluate the event's current `startsAt`, rescheduling a past event into the future via `PUT /api/events/:id` makes its historical `CONFIRMED` bookings eligible for cancellation again.
- **Transactional Atomicity, Inventory Invariant & Historical Integrity:** Conditionally transitions the `Booking` row (`status = CANCELLED`, `cancelledAt = now`) and increments `event.seatsAvailable` by `booking.tickets` inside one `prisma.$transaction`, preserving the inventory invariant (`seatsAvailable + confirmed ticket quantities = initial capacity + seats added`), keeping `tickets`, `unitPrice`, `totalPrice`, and `bookedAt` unchanged, and rolling back completely if either update fails.

### Concurrent Cancellation Behaviour

- **Shared Event-Row Locking:** After a preliminary booking existence/ownership check, `cancelBooking` opens `prisma.$transaction` and acquires `SELECT id FROM events WHERE id = $1::uuid FOR UPDATE` via `backend/src/lib/event-lock.ts` before re-reading the booking and event rows and applying the cancellation and seat restoration.
- **Verified Phase 4B Concurrency Test Results (`backend/tests/bookings-concurrency.test.ts`):** All 8 real PostgreSQL Phase 4B concurrency integration tests pass against `event_booking_test`:
  - Concurrent cancellation of the same booking (4 tickets on 6 remaining seats): 1 HTTP `200`, 1 HTTP `409 BOOKING_ALREADY_CANCELLED`, 0 HTTP `500`s, seats restored once to `10`.
  - Concurrent cancellation of different bookings (3 and 2 tickets on 5 remaining seats): both HTTP `200`, final `seatsAvailable = 10`.
  - Cancellation (`+4` seats) vs. new booking (`-3` seats) on 6 remaining seats: both succeed (`200` + `201`), final `seatsAvailable = 7`.
  - Cancellation (`+4` seats) vs. seat addition (`+5` seats) on 6 remaining seats: both succeed (`200`), final `seatsAvailable = 15`.
  - Cancellation vs. event soft deletion: both orders handled cleanly (`200` + `200` soft-deleted, or `409 EVENT_HAS_ACTIVE_BOOKINGS` + `200` cancelled), seats restored once.
  - Cancellation vs. event future rescheduling: both succeed (`200`), updated `startsAt` applied and booking price/ticket snapshots preserved.
  - Deterministic PostgreSQL lock contention (`pg_stat_activity` + `pg_blocking_pids`): verified waiting cancellations block on the `FOR UPDATE` event lock, reject with `409 BOOKING_ALREADY_CANCELLED` without double-restoring seats if already cancelled while waiting, and reject with `409 EVENT_ALREADY_STARTED` if the event reaches its start time while waiting.

## Frontend Application (Phase 5A)

The React + Vite + TypeScript client (**Evently**) uses Tailwind CSS, Base UI-compatible shadcn/ui components, Lucide React icons, React Router, and Axios. See [docs/api-contracts.md](docs/api-contracts.md) for the verified backend API contracts used by the frontend.

### Connectivity & CORS Configuration

- **Frontend Origin:** `http://localhost:5173` (configured with `strictPort: true` in `frontend/vite.config.ts` so Vite never silently shifts ports).
- **Backend API Base URL:** `http://localhost:4000/api` (configured via `VITE_API_BASE_URL` in `frontend/.env.example`).
- **Backend CORS (`backend/src/config/cors.ts`):** Validates explicit `http:`/`https:` origins from `CORS_ORIGIN` (default `http://localhost:5173`), permits `GET`, `POST`, `PUT`, `DELETE`, `OPTIONS` and `Authorization`, `Content-Type` headers, handles `OPTIONS` preflight before authentication middleware, and keeps `credentials: false` because authentication uses `Authorization: Bearer <token>` headers rather than cookies.
- **Origin Distinction:** `http://localhost:5173` and `http://127.0.0.1:5173` are distinct browser origins; open the frontend at `http://localhost:5173` to match `CORS_ORIGIN`.

### Authentication Flow, Session Restoration & Protected Routing

- **Authentication & Storage:** `POST /api/auth/login` and `POST /api/auth/register` return `{ user, token }`. The JWT access token is stored in `sessionStorage` (`evently_access_token`) and attached to protected API requests via `Authorization: Bearer <token>`.
- **Security Trade-Offs:** `sessionStorage` scopes the token to the active browser tab/session, unlike `localStorage`, and avoids CSRF surface compared to cookie sessions. However, any JavaScript-accessible storage (`sessionStorage`) remains exposed if an XSS vulnerability exists; React JSX text escaping and avoiding `dangerouslySetInnerHTML` are baseline hygiene rather than a complete defense against XSS.
- **Session Restoration:** On startup, if a token exists in `sessionStorage`, `AuthContext` calls `GET /api/auth/me` to restore the verified `User` (including authoritative `role` from PostgreSQL). Invalid/expired (`401`) tokens clear `sessionStorage`; recoverable network/server errors show a retry state.
- **Routing (`frontend/src/App.tsx`):**
  - `/login` and `/register` (`GuestRoute` — redirects authenticated users to `/`)
  - `/` (`DiscoverEventsPage`) and `/my-bookings` (`MyBookingsPage`) (`ProtectedRoute`)
  - `/admin` (`AdminEventsPage`) (`AdminRoute` — requires `role === 'ADMIN'`; regular `USER` accounts see an Access Denied screen)
  - `*` (`NotFoundPage`)

### Event Discovery, Search, Filtering & Ticket Booking (Phase 5B)

- **Discovery Page (`frontend/src/pages/DiscoverEventsPage.tsx`):**
  - On mount (and when revisiting `/`), loads upcoming non-deleted events via `GET /api/events` (never passing `includePast=true`, for both `USER` and `ADMIN` roles), preserving backend `startsAt` ascending / `id` ascending ordering.
  - Renders responsive `EventCard` items (`1` column mobile, `2` columns tablet, `3` columns desktop) with subtle category icon treatments (`Concert`, `Conference`, `Sports`, `Theatre`, `Workshop`, and a neutral fallback icon for arbitrary/unknown categories), local date/time formatting, `Free` label for `0.00` events, sold-out states, and started-event states.
  - Refreshes cancellation-safe read requests using `AbortController`, a latest-request sequence guard, and active-session checks so stale or cancelled responses never overwrite newer results or display misleading errors.
- **Backend-Driven Search & Filtering (`GET /api/events/search`):**
  - Supports `name` (main search bar with 300ms debounce and whitespace trimming), `venue`, `category`, `startDate`, `endBefore`, `minPrice`, and `maxPrice` through a mobile-friendly filter drawer (`EventFilters.tsx`).
  - Maintains separate draft and applied filter states: editing draft filters, clicking **Reset filters** (which clears the draft filter fields inside the open panel without closing it), or closing the panel without clicking **Apply filters** leaves active results unchanged; clicking **Apply filters** after **Reset filters** clears advanced filters while preserving the main name search, and **Clear all** resets all search and filter criteria back to `GET /api/events`.
  - Displays removable active-filter chips (`ActiveFilters.tsx`) and distinct empty states for no upcoming events vs. no matching filtered results.
- **Dynamic Category Options:**
  - Category options are derived case-insensitively and sorted alphabetically from unfiltered upcoming event data, preserving an **All categories** option, supporting arbitrary categories outside initial seed data, and keeping an active category selection intact across filtered searches.
- **Inclusive Local Calendar-Date Filtering & `endBefore` Conversion:**
  - Production date filtering follows the browser's local timezone (IST is never hardcoded in production code).
  - Selecting a **From date** converts local `00:00:00.000` on that calendar date to an ISO 8601 UTC timestamp (`startDate`).
  - Selecting an **Until date** uses local calendar arithmetic to construct `00:00:00.000` on the following calendar day in the browser's local timezone and converts it to an ISO 8601 UTC timestamp (`endBefore`), ensuring the entire selected ending date (including `11:00 PM` / `11:59:59 PM`) is included while midnight on the following day is excluded.
- **Deterministic Test Timezone Configuration:**
  - Automated test expectations do not depend on the host computer's operating system timezone.
  - Primary frontend tests run in `Asia/Kolkata` via `frontend/scripts/run-vitest.mjs` and `frontend/vitest.config.ts` (`pool: 'forks'`, setting `TZ=Asia/Kolkata` before Vitest workers and jsdom initialize).
  - Daylight-saving calendar-arithmetic regression tests (`frontend/tests/date-dst.test.ts`, verifying 23-hour spring and 25-hour autumn days) run in an isolated process configured for `America/New_York` (`npm run test:dst` / `frontend/vitest.dst.config.ts`).
  - Date-dependent tests use Vitest's controlled `Date` clock (`vi.useFakeTimers({ toFake: ['Date'] })`) and restore real clocks after each test.
- **Ticket Booking Dialog (`frontend/src/components/events/BookingDialog.tsx`):**
  - Enforces positive integer ticket quantities (`1 <= tickets <= Math.min(seatsAvailable, 2147483647)`), rejects empty, zero, negative, fractional, and malformed values, permits booking all remaining seats, resets quantity to `1` for each newly opened event, and validates against the backend `Decimal(18, 2)` booking-total ceiling (`9999999999999999.99`).
  - Computes **Estimated total** using exact `BigInt` minor-unit arithmetic (`frontend/src/lib/currency.ts`) without floating-point multiplication, while treating the backend's returned `unitPrice` and `totalPrice` as authoritative.
  - Submits `POST /api/events/:id/book` with `{ tickets }` only, guards against rapid duplicate submissions with a synchronous ref and disabled pending controls, and displays the **You're booked!** confirmation panel (`Booking total`, confirmed status, explicit **View My Bookings** navigation, and **Continue exploring** button without automatic redirects).
- **Conflict Handling, Inventory Refresh & Start-Time Eligibility:**
  - Never performs optimistic seat deduction; updates cards from confirmed backend booking responses and triggers background revalidation preserving active search/filters (keeping the confirmed success panel intact with a manual refresh notice if revalidation fails).
  - Handles `409 INSUFFICIENT_SEATS` strictly according to the verified backend envelope (`error.code`, `error.message`, and `{ field, message }[]` details without inventing numeric availability fields or regex-parsing messages): refreshes current availability (falling back to unfiltered `GET /api/events` if active filters exclude the event), preserves the user's selected quantity without silent reduction, disables confirmation if unavailable/sold out or if refresh fails, and handles `409 EVENT_ALREADY_STARTED`, `404 EVENT_NOT_FOUND`, and `400 BOOKING_TOTAL_LIMIT_EXCEEDED`.
  - Handles ambiguous network/timeout booking outcomes without automatic retry by preventing immediate duplicate submission, prompting the user to check **My Bookings** before attempting another booking, and offering an explicit **Check My Bookings** navigation action. Full request idempotency remains outside scope, and no payment processing exists.
  - **No Event-Expiry Timers or Polling:** No page-level intervals, per-card timers, countdowns, or periodic inventory polling are implemented. An idle event card may retain its previous visual state until a refresh, natural render, or interaction. The frontend evaluates `startsAt > now` on load/refresh and performs immediate start-time checks before opening the booking dialog and before submitting a booking, while the backend remains authoritative for rejecting started-event bookings.

### My Bookings & Booking Cancellation (Phase 5C)

- **Booking History Integration (`frontend/src/pages/MyBookingsPage.tsx` & `frontend/src/services/bookings.service.ts`):**
  - Fetches the authenticated user's complete booking history from `GET /api/bookings/me` on mount, when revisiting `/my-bookings`, and on manual refresh without sending client-supplied `userId` values or query parameters (both regular `USER` and `ADMIN` accounts view only their own bookings).
  - Preserves backend newest-first ordering (`bookedAt` desc, `id` desc), renders vertically stacked `BookingCard` components with shared Evently category visuals, local date/time formatting, and supports cancellation-safe reads with `AbortController`, request sequence guards, and active-session isolation.
  - Returning to Discover (`/`), refreshes upcoming event inventory via a fresh `GET /api/events` request.
- **Summary Counts & Local Booking-History Filters (`BookingSummary.tsx`, `BookingHistoryFilters.tsx`):**
  - Computes **Total bookings** (record count, not ticket count), **Upcoming**, and **Cancelled** metrics across the complete retrieved collection.
  - Filters locally across **All bookings**, **Upcoming** (`CONFIRMED`, active event, `startsAt > now`), **Past** (`CONFIRMED`, `startsAt <= now`), and **Cancelled** (`CANCELLED`) tabs without extra API calls, keeping soft-deleted future-event bookings accessible under **All bookings** and preserving the selected tab across refreshes.
- **Historical Snapshots & Event Availability:**
  - Displays stored `Booking.unitPrice`, `Booking.totalPrice`, `tickets`, `bookedAt`, and `cancelledAt` snapshots (`Free` for `"0.00"` or exact `BigInt`-backed INR formatting under **Booking total**) without recalculating from current event prices.
  - Identifies soft-deleted events as **Event unavailable** and past confirmed bookings as **Past event** while preserving historical booking details.
- **No-Timer Cancellation Eligibility & Confirmation Dialog (`CancelBookingDialog.tsx`):**
  - Evaluates cancellation eligibility (`canCancel === true`, `status === 'CONFIRMED'`, `event.deletedAt === null`, `event.startsAt > now`) on card render, refresh, dialog open, and immediately before submission—with no page-level intervals, countdowns, or cancellation-expiry timers.
  - Confirmation modal (`Cancel this booking?`) focuses the non-destructive **Keep booking** action first, explains that all tickets in the booking will be cancelled and cannot be undone (no partial cancellation or refund promises), and submits `POST /api/bookings/:id/cancel` using the booking UUID with no unsupported payload fields and synchronous + pending-state duplicate submission protection.
- **Transaction-Result State Updates, Conflicts & Ambiguous Outcome Recovery:**
  - Applies cancellation strictly from confirmed backend responses (no optimistic `CANCELLED` transitions), merges returned fields while preserving nested event data, shows **Booking cancelled successfully.**, and revalidates history (retaining confirmed cancelled state with a refresh prompt if revalidation fails).
  - Handles `409 BOOKING_ALREADY_CANCELLED`, `409 EVENT_ALREADY_STARTED`, `409 EVENT_UNAVAILABLE`, `404 BOOKING_NOT_FOUND`, `403 FORBIDDEN`, and `409 SEAT_CAPACITY_LIMIT_EXCEEDED` cleanly while refreshing authoritative history.
  - Handles ambiguous timeout/network cancellation outcomes without automatic retry by refreshing `GET /api/bookings/me`, matching the booking by ID to show its authoritative `CANCELLED` or `CONFIRMED` state, and offering manual **Refresh booking status** recovery if refresh fails.

### Administrator Event Management (Phase 5D)

- **Administrator-Only Access & Listing (`frontend/src/pages/AdminEventsPage.tsx`):**
  - Protected on the client by `AdminRoute` (regular `USER` accounts see **Access denied** and never initiate protected administrator listing requests; unauthenticated visitors redirect to `/login`), while the backend remains the authoritative boundary (`requireAdmin` and `403 FORBIDDEN` on `includePast=true` for non-admin users).
  - Unlike **Discover** (`GET /api/events`, which always requests upcoming events only even for administrators), **Manage events** requests `GET /api/events?includePast=true` on mount, on manual refresh, and after mutations so administrators see both upcoming and past non-deleted events in backend `startsAt` ascending / `id` ascending order while soft-deleted events remain excluded.
- **Summary Counts, Local Status Tabs & Responsive Layout:**
  - Displays four compact summary cards (**Total events**, **Upcoming**, **Past**, and **Sold out**, where **Sold out** is strictly upcoming events with `0` available seats) computed from the complete unfiltered administrator collection.
  - Defaults to the **All events** tab and filters locally across **All events**, **Upcoming**, **Past**, and **Sold out** without extra API calls, preserving the active tab across refreshes and mutations.
  - Renders a structured desktop table (`AdminEventsTable.tsx`) and matching mobile cards (`AdminEventCard.tsx`) sharing common status, formatting (`Free` for `"0.00"` or exact `BigInt`-backed INR), and three-dot action-menu logic (`EventActionsMenu.tsx`).
- **Administrator Search, Inclusive Dates & Dynamic Categories:**
  - Searches via `GET /api/events/search?includePast=true` using the 300ms debounced name query and advanced filter drawer (`EventFilters.tsx`), reusing local calendar-date to UTC `startDate` / exclusive `endBefore` conversion for both historical and upcoming dates and preserving draft-only **Reset filters** behavior.
  - Derives category options dynamically (case-insensitively deduplicated and sorted) from the unfiltered administrator collection so historical and arbitrary categories remain available.
- **Event Creation & Partial Editing (`EventFormDialog.tsx`, `frontend/src/lib/event-form.ts`):**
  - **Create Event (`POST /api/events`):** Pre-fills `eventCode` on the client with the next available sequential `EVT-XXX` code derived from the unfiltered active event collection (remaining fully editable by the administrator), validates normalized uppercase `eventCode` (3–30 chars), trimmed `name`/`venue`/`category` (supporting existing category suggestions or arbitrary new categories), numeric `ticketPrice` (`0` for free events, up to `Decimal(10, 2)`), integer `seatsAvailable` (`0` allowed for sold-out upcoming events, up to `2147483647`), and strictly future local date/time converted to ISO 8601 UTC while rejecting nonexistent spring DST local times.
  - **Edit Event (`PUT /api/events/:id`):** Prepopulates local date/time inputs from UTC timestamps, keeps `seatsAvailable` read-only (disallowing direct seat edits), disables **Save changes** when no fields differ, and submits changed-fields-only payloads. Preserves existing historical `startsAt` timestamps (including seconds and milliseconds) when editing descriptive fields on past events, validates future `startsAt` only when start date/time is actually modified, and supports rescheduling past events into the future.
- **Administrative Seat Addition (`AddSeatsDialog.tsx`):**
  - Enabled only for upcoming events (`startsAt > now`; disabled for past or exact-start events) and rechecked immediately before submission without timers.
  - Validates positive integer increments (`1` to `2147483647`) and local capacity ceiling checks, submits `{ seats }` to `POST /api/events/:id/add-seats`, handles `409 SEAT_CAPACITY_LIMIT_EXCEEDED` and `409 EVENT_ALREADY_STARTED`, and updates inventory strictly from the backend-confirmed `seatsAvailable` response rather than local estimates.
- **Soft Deletion & Historical Integrity (`DeleteEventDialog.tsx`):**
  - Opens a confirmation modal (**Delete this event?**) focused initially on **Keep event**, explains that listings will exclude the event while preserving historical bookings with no restoration, and submits `DELETE /api/events/:id` (handling `{ success: true, message }` without requiring a `data` property).
  - Enforces backend active-booking restrictions (`409 EVENT_HAS_ACTIVE_BOOKINGS` keeps the event visible), allows soft deletion of past events, and never physically deletes historical booking records.
- **Mutation Safety, Ambiguous Outcomes & No-Timer Architecture:**
  - Uses backend-authoritative updates (no optimistic mutations), synchronous + pending duplicate-submission guards, cancellation-safe reads (`AbortController`, request sequence guards, and session isolation), separate refresh-failure warnings with manual retry when a confirmed mutation's follow-up read fails, and non-retrying recovery flows for ambiguous network/server outcomes (checking active codes for create, latest record for edit, refreshed availability requiring explicit user acknowledgement for add-seats, and unfiltered `GET /api/events?includePast=true` for delete).
  - Preserves the no-timer architecture with zero event-expiry intervals or periodic inventory polling.

### Completed Frontend Implementation Scope

- **Implemented (Phases 5A, 5B, 5C & 5D):** Design system, shared Axios client and error normalization, `sessionStorage` persistence, `AuthContext`, `ProtectedRoute`/`AdminRoute`/`GuestRoute`, Login and Registration pages, responsive navbar/profile menu/mobile drawer, `NotFoundPage`, Event Discovery, Search, Filtering, and Ticket Booking (`DiscoverEventsPage`), My Bookings History & Full-Booking Cancellation (`MyBookingsPage`), and Administrator Event Management (`AdminEventsPage`).

## Final Testing & Coverage Results

Full execution details, per-file breakdowns, concurrency checks, rollback verification, and timezone test methodology are documented in [docs/test-report.md](docs/test-report.md).

| Suite | Command | Result | Coverage (Stmts / Branch / Funcs / Lines) |
|---|---|---|---|
| **Backend** (`backend/`) | `npm run test:coverage` | **176 passed** (15 files) | `95.87%` / `91.93%` / `98.82%` / `95.87%` |
| **Frontend Primary** (`frontend/`, `TZ=Asia/Kolkata`) | `npm run test:coverage` | **90 passed** (15 files) | `90.54%` / `83.87%` / `85.77%` / `90.54%` |
| **Frontend DST** (`frontend/`, `TZ=America/New_York`) | `npm run test:dst` | **4 passed** (1 file) | — |
| **Total Passing Tests** | — | **270 passed** (31 test file runs) | — |

All final quality checks passed after the final code edit:

- `backend/`: `npm run build`, `npm run lint`, and `npm run format:check` passed.
- `frontend/`: `npm run build`, `npm run lint`, and `npm run format:check` passed.

## Application Screenshots

> **Status:** Screenshot files are pending manual capture and placement in `docs/screenshots/`. No placeholder or unverified image references are included below until the actual PNG files exist.

Expected screenshots grouped by application flow (`docs/screenshots/`):

### Authentication
- `login.png` — Login page (pending)
- `register.png` — Registration page (pending)

### Event Discovery and Booking
- `discover-events.png` — Event discovery grid (pending)
- `event-filters.png` — Search bar and advanced filter drawer (pending)
- `booking-dialog.png` — Ticket booking dialog (pending)
- `booking-confirmation.png` — Confirmed booking summary state (pending)

### Booking History and Cancellation
- `my-bookings.png` — User booking history and status filters (pending)
- `cancellation-dialog.png` — Booking cancellation confirmation modal (pending)

### Administrator Event Management
- `admin-events.png` — Administrator event management table and summary cards (pending)
- `create-event.png` — Create event dialog (pending)
- `edit-event.png` — Edit event dialog (pending)
- `add-seats.png` — Add seats dialog (pending)
- `delete-event.png` — Soft-delete confirmation dialog (pending)

### Responsive Interface
- `mobile-view.png` — Mobile responsive layout and navigation drawer (pending)

## Security Considerations

- **Password & Secret Hygiene:** Passwords are hashed with `bcrypt` (10 rounds) enforcing the 72 UTF-8 byte boundary without silent trimming. `JWT_SECRET` requires at least 32 UTF-8 bytes and rejects placeholder values on startup.
- **Database Isolation & Least Privilege:** Development (`event_booking_dev`), Prisma shadow (`event_booking_shadow`), and test (`event_booking_test`) databases use separated non-superuser roles (`event_dev_user` and `event_test_user`), and automated tests verify active PostgreSQL identity before mutating data.
- **Server-Authoritative RBAC & Ownership:** All protected routes authenticate JWT `HS256` tokens and re-load authoritative user roles from PostgreSQL. Administrative mutations require `ADMIN`, and booking history/cancellation enforce authenticated ownership (`req.user.id`).
- **Error Redaction & CORS:** Error responses redact stack traces, SQL queries, and secrets in HTTP responses, while CORS restricts browser requests to explicit `CORS_ORIGIN` values.
- **Client Token Storage Trade-Off:** JWT tokens are stored in `sessionStorage` and sent via `Authorization: Bearer <token>` headers rather than cookies, scoping tokens to the active browser tab while relying on React JSX escaping and strict avoidance of raw HTML injection (`dangerouslySetInnerHTML`).

## Known Limitations

- **No Pagination:** `GET /api/events`, `GET /api/events/search`, and `GET /api/bookings/me` return complete result sets for the assessment scope rather than paginated pages.
- **No Request Idempotency Keys or Payment Processing:** Booking creation and cancellation rely on client duplicate-submission guards and recovery guidance (`My Bookings` / status refresh) rather than server-side idempotency keys or payment gateway integration.
- **No Live Expiry Timers or Polling:** Event cards and booking cancellation buttons do not run background polling or live countdown timers; eligibility is evaluated on load, refresh, and immediately before submission, with the backend acting as the final authority.
- **Baseline Browser XSS Scope:** Advanced browser security headers (such as a strict Content Security Policy) and `HttpOnly` cookie refresh-token rotation are outside the assessment scope.

## My AI Usage

This project used **ChatGPT by OpenAI** and **Google Antigravity** as development assistants alongside direct developer review, testing, and decision-making. Complete original conversation histories are tracked in the [prompts/](prompts/) directory and indexed in [prompts/README.md](prompts/README.md).

> **Conversation Archive Status:** Approved Antigravity conversation IDs (`prompts/antigravity/`) and manual ChatGPT conversation text copies (`prompts/chatgpt/`) are currently **pending** developer approval/placement; not all conversation histories have been added to the repository yet.

### ChatGPT by OpenAI

Used for:

- Understanding assignment requirements.
- Architecture and technology-stack planning.
- Database schema discussion.
- API contract planning.
- Authentication and authorization planning.
- Transactional booking and cancellation rules.
- Concurrency and inventory integrity test planning.
- Breaking implementation into manageable phases.
- Preparing implementation instructions.
- Frontend design and user-experience planning.
- Reviewing implementation reports.
- Identifying edge cases and regression scenarios.
- Preparing submission documentation.

### Google Antigravity

Used for:

- Repository implementation.
- Backend and frontend development.
- Writing and executing automated tests.
- Red-Green-Refactor development.
- Debugging.
- Refactoring.
- TypeScript and configuration corrections.
- Documentation updates.
- Local Git commits.

### Developer Involvement

While AI tools assisted with planning, code generation, and automated test execution, the developer remained actively responsible for directing requirements, reviewing outputs, and verifying real application behavior:

- **Reviewing and approving architectural decisions and business rules:** Reviewed the `Routes → Controllers → Services → Prisma` architecture, PostgreSQL `FOR UPDATE` locking strategy, isolated test database setup, and frontend state/UX boundaries before and after each phase.
- **Reviewing implementation reports and manually testing application behaviour:** Verified running backend/frontend behavior manually in the browser across authentication, event discovery, booking, cancellation, and admin flows.
- **Identifying usability issues and requesting corrections:** Caught UI/UX edge cases during manual review and requested targeted fixes.
- **Reviewing completed application functionality:** Verified final feature completeness, security posture, and test coverage before submission.

Genuine examples of developer-guided corrections and engineering rigor in this project include:

1. **Role-aware post-login redirection correction:** Corrected `GuestRoute` / post-login redirection behavior so authenticated regular `USER` accounts redirected away from `/login` do not retain an `/admin` destination they are not authorized to access (`1dad89d`).
2. **Filter-reset UX correction:** Refined the advanced filter panel in `EventFilters.tsx` so **Reset filters** clears only draft fields while keeping the drawer open, preserving active results until **Apply filters** is clicked (`9d058f9`), and later removed the duplicate browser-native search cancel icon (`77d3242`).
3. **Concurrent overbooking prevention:** Enforced shared PostgreSQL `SELECT ... FOR UPDATE` row locking across booking, seat addition, event updates, soft deletion, and booking cancellation, verified with 20 real PostgreSQL concurrency tests including `pg_stat_activity` / `pg_blocking_pids` contention checks (`bookings-concurrency.test.ts`).
4. **Actual PostgreSQL transaction rollback verification:** Added integration tests that force persistence failures inside `prisma.$transaction` after initial conditional writes succeed, confirming PostgreSQL rolls back seat decrements on failed bookings (`bookings.test.ts`) and status updates on failed cancellations (`booking-cancellation.test.ts`).
5. **Deterministic timezone testing:** Configured primary frontend tests to execute deterministically under `TZ=Asia/Kolkata` via `pool: 'forks'` and added an isolated `TZ=America/New_York` DST test suite (`npm run test:dst`) covering 23-hour spring and 25-hour autumn calendar transitions (`date-dst.test.ts`).
6. **Historical booking price preservation:** Persisted `unitPrice` and `totalPrice` snapshots on `Booking` records using exact `Prisma.Decimal` arithmetic so subsequent `PUT /api/events/:id` price updates never mutate past or existing booking totals.

### Reflection on AI-Assisted Development

- **Benefits:** Breaking the project into small, well-specified phases enabled fast progress while maintaining strict Red–Green–Refactor TDD discipline, high automated test coverage, and thorough edge-case verification (such as concurrency lock contention and DST calendar boundaries).
- **Limitations:** AI-generated UI and routing flows still required hands-on manual testing to catch subtle UX issues (such as role-aware redirect edges, filter drawer reset behavior, shared validation error placement, and browser-native search input styling) and required explicit guardrails (like test-database identity checks and strict commit verification) to ensure safe execution.
- *(Note for developer confirmation: Please review and confirm or adjust these reflection points to match your personal experience before final submission.)*
