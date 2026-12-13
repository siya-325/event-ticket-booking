# Final Test & Verification Report

**Project:** Event Ticket Booking System (`Evently`)  
**Runtime Environment:** Node.js `v24.24.0` (Node 24 LTS), PostgreSQL 15 (local Homebrew installation)  
**Test Framework:** Vitest `v3.2.7`, `@vitest/coverage-v8`, Supertest `v7.0.0`, React Testing Library, jsdom  

---

## 1. Executive Summary

| Check | Scope | Result | Details |
|---|---|---|---|
| **Backend Automated Tests** | `backend/` (`npm run test:coverage`) | **176 passed** | 15 test files, 0 failed, 0 skipped (`7.60s`) |
| **Frontend Primary Tests** | `frontend/` (`npm run test:coverage`, `TZ=Asia/Kolkata`) | **90 passed** | 15 test files, 0 failed, 0 skipped (`9.56s`) |
| **Frontend DST Tests** | `frontend/` (`npm run test:dst`, `TZ=America/New_York`) | **4 passed** | 1 test file (`tests/date-dst.test.ts`), 0 failed (`607ms`) |
| **Total Passing Tests** | Backend + Frontend Primary + Frontend DST | **270 passed** | 31 test file runs, 0 failed, 0 skipped |
| **Backend TypeScript Build** | `backend/` (`npm run build`) | **Passed** | `tsc` exited with code `0` |
| **Frontend Production Build** | `frontend/` (`npm run build`) | **Passed** | `tsc -b && vite build` (`2064` modules, built in `1.81s`) |
| **Backend ESLint** | `backend/` (`npm run lint`) | **Passed** | `eslint .` exited with code `0` |
| **Frontend ESLint** | `frontend/` (`npm run lint`) | **Passed** | `eslint .` exited with code `0` |
| **Backend Prettier** | `backend/` (`npm run format:check`) | **Passed** | All matched files formatted |
| **Frontend Prettier** | `frontend/` (`npm run format:check`) | **Passed** | All matched files formatted |

---

## 2. Coverage Summary (`@vitest/coverage-v8`)

### Backend Coverage (`backend/vitest.config.ts`, excluding `src/server.ts`)

| Metric | Percentage |
|---|---|
| **Statements** | `95.87%` |
| **Branches** | `91.93%` |
| **Functions** | `98.82%` |
| **Lines** | `95.87%` |

### Frontend Coverage (`frontend/vitest.config.ts`, excluding `src/main.tsx` and `src/components/ui/**`)

| Metric | Percentage |
|---|---|
| **Statements** | `90.54%` |
| **Branches** | `83.87%` |
| **Functions** | `85.77%` |
| **Lines** | `90.54%` |

---

## 3. Execution Commands

### Backend (`cd backend`)

```bash
npm run test:coverage
npm run build
npm run lint
npm run format:check
```

### Frontend (`cd frontend`)

```bash
npm run test:coverage
npm run test:dst
npm run build
npm run lint
npm run format:check
```

---

## 4. Test Suite Breakdown

### Backend (`15` Test Files — `176` Passing Tests)

| Test File | Tests Passed | Focus Area |
|---|---|---|
| `tests/auth-endpoints.test.ts` | 12 | Registration, login, bcrypt hashing, 72-byte password limits, duplicate email conflicts |
| `tests/auth-middleware.test.ts` | 9 | JWT bearer verification, DB role resolution, `ADMIN` authorization enforcement |
| `tests/jwt-config.test.ts` | 14 | `HS256` token signing/verification, `JWT_SECRET` entropy and format validation |
| `tests/db-safety.test.ts` | 11 | Isolated test database guard (`event_booking_test` / `event_test_user`) |
| `tests/db-schema.test.ts` | 9 | PostgreSQL constraints (`CHECK`, `UNIQUE`, foreign keys) and Prisma schema invariants |
| `tests/events-management.test.ts` | 25 | Event creation, partial updates, past-event rescheduling, soft deletion, active-booking guard |
| `tests/events-search.test.ts` | 16 | `GET /api/events`, `GET /api/events/search`, SQL wildcard escaping, date bounds, `includePast` |
| `tests/seat-addition.test.ts` | 9 | `POST /api/events/:id/add-seats`, `INT4` capacity bounds, sold-out replenishment |
| `tests/bookings.test.ts` | 16 | Transactional ticket booking, exact `Prisma.Decimal` totals, price snapshots, DB rollback |
| `tests/bookings-history.test.ts` | 9 | `GET /api/bookings/me`, strict ownership, newest-first ordering, `canCancel` eligibility |
| `tests/booking-cancellation.test.ts` | 14 | `POST /api/bookings/:id/cancel`, ownership checks, seat restoration, DB rollback |
| `tests/bookings-concurrency.test.ts` | 20 | Real PostgreSQL concurrent booking (`12` tests) & cancellation (`8` tests) + `FOR UPDATE` locks |
| `tests/cors.test.ts` | 7 | Frontend origin allowlist, `OPTIONS` preflight, non-browser client behavior |
| `tests/error-middleware.test.ts` | 4 | Centralized error handling, `404` handling, secret/stack redaction |
| `tests/health.test.ts` | 1 | `GET /api/health` readiness response |

### Frontend Primary (`15` Test Files — `90` Passing Tests, `TZ=Asia/Kolkata`)

| Test File | Tests Passed | Focus Area |
|---|---|---|
| `tests/api-and-storage.test.ts` | 7 | Axios client config, `sessionStorage` token storage, API error normalization |
| `tests/auth-and-routing.test.tsx` | 13 | `AuthContext` restoration, `ProtectedRoute`, `AdminRoute`, `GuestRoute` |
| `tests/auth-forms.test.tsx` | 6 | Login & registration validation, password byte limit, duplicate-submit prevention |
| `tests/app-layout.test.tsx` | 6 | Responsive navbar, navigation links, profile dropdown, mobile drawer |
| `tests/date-and-currency.test.ts` | 7 | Local date/time formatting, UTC conversion, exact `BigInt` minor-unit INR formatting |
| `tests/event-discovery.test.tsx` | 5 | Event discovery feed, sold-out/started states, category visuals |
| `tests/event-filters.test.tsx` | 4 | Debounced search, draft vs. applied filter state, `Reset filters` vs. `Clear all`, stale-response cancellation |
| `tests/booking-dialog.test.tsx` | 4 | Quantity validation, exact estimated totals, booking confirmation, View My Bookings navigation |
| `tests/booking-conflicts.test.tsx` | 10 | `409 INSUFFICIENT_SEATS` availability refresh, booking & cancellation conflicts, ambiguous outcomes |
| `tests/bookings-history.test.tsx` | 4 | Booking history ordering, local filtering tabs, summary counts, historical price snapshots |
| `tests/booking-cancellation.test.tsx` | 3 | Cancellation confirmation dialog, `Keep booking` focus, duplicate-submit protection |
| `tests/admin-events.test.tsx` | 5 | Admin `includePast=true` listing, summary counts, status tabs, historical search |
| `tests/admin-event-form.test.tsx` | 8 | Event creation, auto-generated editable `EVT-XXX` codes, editing, past-event rescheduling |
| `tests/admin-event-actions.test.tsx` | 5 | Admin seat addition, soft deletion, `409 EVENT_HAS_ACTIVE_BOOKINGS`, ambiguous failure recovery |
| `tests/admin-event-conflicts.test.tsx` | 3 | Search race safety, stale refresh guards, logout/account-switch isolation |

### Frontend DST Regression (`1` Test File — `4` Passing Tests, `TZ=America/New_York`)

| Test File | Tests Passed | Focus Area |
|---|---|---|
| `tests/date-dst.test.ts` | 4 | 23-hour spring transition, 25-hour autumn transition, nonexistent spring DST time rejection |

---

## 5. Methodology & Key Verification Highlights

### Genuine Test-Driven Development (Red–Green–Refactor)

Backend and frontend features were developed using Red–Green–Refactor cycles visible in the Git commit history: failing tests were written and committed first (`test: ...`), followed by minimal passing implementations (`feat: ...` / `fix: ...`), and subsequent clarity/deduplication passes (`refactor: ...`) verified against the full regression suite.

### Concurrent Booking & Cancellation Verification

`backend/tests/bookings-concurrency.test.ts` executes `20` real PostgreSQL concurrency tests against `event_booking_test` using shared row-level `SELECT id FROM events WHERE id = $1::uuid FOR UPDATE` locking (`backend/src/lib/event-lock.ts`):

- **Concurrent Booking (`12` Phase 4A tests):** Verifies concurrent overbooking prevention (2 users requesting 2 seats each on 3 seats → 1 `201`, 1 `409 INSUFFICIENT_SEATS`), compatible concurrent bookings, last-seat contention, sold-out contention, 10-way high contention on 5 seats (5 `201`, 5 `409`, 0 `500`s), concurrent booking vs. seat addition, concurrent seat additions, booking vs. soft deletion, booking vs. price update snapshot consistency, and deterministic PostgreSQL lock-wait verification via `pg_stat_activity` and `pg_blocking_pids` (including events becoming insufficient, soft-deleted, or reaching `startsAt` while blocked).
- **Concurrent Cancellation (`8` Phase 4B tests):** Verifies concurrent cancellation of the same booking (1 `200`, 1 `409 BOOKING_ALREADY_CANCELLED`, seats restored exactly once), concurrent cancellations of distinct bookings, cancellation vs. new booking, cancellation vs. seat addition, cancellation vs. soft deletion, cancellation vs. future rescheduling, and deterministic lock-wait verification when a booking is cancelled or an event starts while waiting on the `FOR UPDATE` lock.

### Transaction Rollback Verification

- **Booking Rollback (`backend/tests/bookings.test.ts`):** Verifies that when booking persistence fails inside `prisma.$transaction` after the conditional `seatsAvailable` decrement succeeds, PostgreSQL rolls back the seat deduction completely (`seatsAvailable` remains unchanged and no `Booking` row is persisted).
- **Cancellation Rollback (`backend/tests/booking-cancellation.test.ts`):** Verifies that when seat restoration fails inside `prisma.$transaction` after the conditional booking status update succeeds, PostgreSQL rolls back the booking `status` (`CONFIRMED`) and `cancelledAt` (`null`) completely.

### Isolated Test Database Configuration

- Backend tests run sequentially (`fileParallelism: false` in `backend/vitest.config.ts`) against `event_booking_test` using the dedicated non-superuser role `event_test_user`.
- `backend/tests/setup.ts` requires `backend/.env.test` and loads it with `override: true` before Prisma initializes.
- `backend/src/lib/db-safety.ts` verifies `NODE_ENV === 'test'`, parses `DATABASE_URL`, and queries PostgreSQL `SELECT current_database(), current_user` to guarantee tests never touch `event_booking_dev`.

### Deterministic Timezone Testing

- Primary frontend tests execute under `TZ=Asia/Kolkata` via `frontend/scripts/run-vitest.mjs` and `frontend/vitest.config.ts` (`pool: 'forks'`), isolating test assertions from the host OS timezone.
- Daylight-saving edge cases run in an isolated process under `TZ=America/New_York` (`npm run test:dst` / `frontend/vitest.dst.config.ts`), verifying local calendar boundary arithmetic across 23-hour spring and 25-hour autumn DST transitions and rejecting nonexistent local wall-clock times.
- Time-sensitive tests control `Date` deterministically with `vi.useFakeTimers({ toFake: ['Date'] })` and restore real timers after each test.
