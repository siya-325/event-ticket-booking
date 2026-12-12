# Verified Backend API Contracts (Phase 5A Reference)

Source of truth: backend routes, validators, controllers, services, middleware, and integration tests in `backend/src/` and `backend/tests/`.

## Base Configuration

- **Backend API base URL:** `http://localhost:4000/api`
- **Frontend local origin:** `http://localhost:5173` (`localhost` and `127.0.0.1` are distinct browser origins)
- **Frontend environment variable:** `VITE_API_BASE_URL` (defined in `frontend/.env.example`)
- **Authentication mechanism:** `Authorization: Bearer <token>` (HS256 JWT stored in browser `sessionStorage`; no cookies)

## Response Envelopes

### Standard Success Envelope

```json
{
  "success": true,
  "message": "...",
  "data": {}
}
```

- **Exceptions:**
  - `GET /api/health` returns `{ "status": "ok", "timestamp": "<ISO-8601-UTC>" }` (no `success`/`data` envelope).
  - `DELETE /api/events/:id` returns `{ "success": true, "message": "Event deleted successfully." }` (no `data` field).

### Standard Error Envelope

```json
{
  "success": false,
  "error": {
    "code": "ERROR_CODE",
    "message": "Human-readable error message.",
    "details": [{ "field": "email", "message": "Please provide a valid email address." }]
  }
}
```

- `error.details` is omitted when not applicable; when present (e.g., `VALIDATION_ERROR`, `INVALID_EVENT_DATE`, `INSUFFICIENT_SEATS`, `BOOKING_TOTAL_LIMIT_EXCEEDED`), it is an array of `{ field: string; message: string }`.
- Unmatched routes return `404` with `code: "NOT_FOUND"`.
- Malformed JSON returns `400` with `code: "INVALID_JSON"`.
- Unexpected server errors return `500` with `code: "INTERNAL_SERVER_ERROR"`.

---

## Core Serialized Types

### `User` (`AuthenticatedUser`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | UUID |
| `name` | `string` | |
| `email` | `string` | Lowercase |
| `role` | `'USER' \| 'ADMIN'` | Source of truth is PostgreSQL (`users.role`) |

### `Event` (`SerializedEvent`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | UUID |
| `eventCode` | `string` | Uppercase, 3–30 chars |
| `name` | `string` | |
| `venue` | `string` | |
| `category` | `string` | |
| `startsAt` | `string` | ISO 8601 UTC timestamp |
| `ticketPrice` | `string` | Two-decimal string (e.g. `"999.50"`, `"0.00"`) |
| `seatsAvailable` | `number` | Non-negative integer (`INT4`) |
| `createdAt` | `string` | ISO 8601 UTC timestamp |
| `updatedAt` | `string` | ISO 8601 UTC timestamp |
| `deletedAt` | `string \| null` | ISO 8601 UTC timestamp or `null` |

### `Booking` (`SerializedBooking`)

| Field | Type | Notes |
|---|---|---|
| `id` | `string` | UUID |
| `userId` | `string` | UUID |
| `eventId` | `string` | UUID |
| `tickets` | `number` | Positive integer |
| `unitPrice` | `string` | Two-decimal string |
| `totalPrice` | `string` | Two-decimal string |
| `status` | `'CONFIRMED' \| 'CANCELLED'` | |
| `bookedAt` | `string` | ISO 8601 UTC timestamp |
| `cancelledAt` | `string \| null` | ISO 8601 UTC timestamp or `null` |

### `BookingHistoryItem` (`SerializedBookingHistoryItem`)

Extends `Booking` with:

| Field | Type | Notes |
|---|---|---|
| `canCancel` | `boolean` | `status === 'CONFIRMED' && event.deletedAt === null && event.startsAt > now` |
| `event` | `object` | `{ id, eventCode, name, venue, category, startsAt, deletedAt }` (subset of `Event`) |

---

## Verified Endpoints

### Health

- `GET /api/health` — Public. `200` `{ status: 'ok', timestamp }`.

### Authentication

- `POST /api/auth/register` — Public. `.strict()` body `{ name, email, password }`:
  - `name`: string, trimmed, 2–100 chars.
  - `email`: string, trimmed, lowercased, valid email.
  - `password`: string (not trimmed), min 8 chars, max 72 UTF-8 bytes.
  - Rejects extra fields (`role`, `confirmPassword`, etc.) with `400 VALIDATION_ERROR`.
  - `201`: `{ success: true, message, data: { user, token } }`.
  - Errors: `400 VALIDATION_ERROR`, `400 INVALID_JSON`, `409 EMAIL_ALREADY_EXISTS`.
- `POST /api/auth/login` — Public. `.strict()` body `{ email, password }`:
  - `email`: string, trimmed, lowercased, valid email.
  - `password`: string (not trimmed), min 1 char, max 72 UTF-8 bytes.
  - `200`: `{ success: true, message, data: { user, token } }`.
  - Errors: `400 VALIDATION_ERROR`, `400 INVALID_JSON`, `401 INVALID_CREDENTIALS`.
- `GET /api/auth/me` — Requires `Authorization: Bearer <token>`.
  - `200`: `{ success: true, message, data: { user } }` (note: no `token` field).
  - Errors: `401 UNAUTHORIZED`.

### Events (for Phase 5B/5D reference)

All require `Authorization: Bearer <token>` (`401 UNAUTHORIZED` if missing/invalid).

- `GET /api/events` — `USER` or `ADMIN`. Optional query `includePast` (`"true" | "false"`, `ADMIN` only for `"true"` else `403 FORBIDDEN`). `200` `{ events, total }`.
- `GET /api/events/search` — `USER` or `ADMIN`. Optional `.strict()` query `{ name, venue, category, startDate, endDate, endBefore, minPrice, maxPrice, includePast }`. `200` `{ events, total }`.
- `POST /api/events` — `ADMIN` only (`403 FORBIDDEN`). `.strict()` body `{ eventCode, name, venue, category, startsAt, ticketPrice, seatsAvailable }`. `201` `{ event }`.
- `PUT /api/events/:id` — `ADMIN` only. `.strict()` partial body of `{ eventCode, name, venue, category, startsAt, ticketPrice }` (min 1 field; `seatsAvailable` rejected). `200` `{ event }`.
- `DELETE /api/events/:id` — `ADMIN` only. `200` `{ success: true, message }` (no `data`). Errors: `404 EVENT_NOT_FOUND`, `409 EVENT_HAS_ACTIVE_BOOKINGS`.
- `POST /api/events/:id/book` — `USER` or `ADMIN`. `.strict()` body `{ tickets }`. `201` `{ booking, seatsAvailable }`.
- `POST /api/events/:id/add-seats` — `ADMIN` only. `.strict()` body `{ seats }`. `200` `{ eventId, seatsAdded, seatsAvailable }`.

### Bookings (for Phase 5C reference)

All require `Authorization: Bearer <token>`.

- `GET /api/bookings/me` — `USER` or `ADMIN`. Rejects any query params (`400 VALIDATION_ERROR`). `200` `{ bookings, total }`.
- `POST /api/bookings/:id/cancel` — Booking owner (`USER` or `ADMIN`, else `403 FORBIDDEN`). Rejects query params or non-empty body. `200` `{ booking, seatsAvailable }`.

---

## Notes & Discrepancies Observed During Inspection

1. `DELETE /api/events/:id` omits `data` (`{ success: true, message }`), and `GET /api/health` returns `{ status, timestamp }` rather than the `{ success, message, data }` envelope.
2. `GET /api/auth/me` returns `{ user }` without `token`, whereas `/register` and `/login` return `{ user, token }`.
3. `GET /api/bookings/me` returns `BookingHistoryItem` with `canCancel` and a subset `event` object (`{ id, eventCode, name, venue, category, startsAt, deletedAt }`), whereas `POST /api/events/:id/book` and `POST /api/bookings/:id/cancel` return `Booking` without `canCancel` or `event`.
4. `GET /api/events` also accepts `?includePast=true` for `ADMIN` users (`listEventsQuerySchema`), matching `GET /api/events/search`.
5. `backend/src/app.ts` had `credentials: true` in `cors(...)`, which is unnecessary for Bearer token auth and should be disabled in Cycle B.
