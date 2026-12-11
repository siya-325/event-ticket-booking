# Project Rules & Guidelines (`AGENTS.md`)

This file defines the permanent development rules, approved technology stack, Test-Driven Development (TDD) workflow, and Git/AI transparency conventions for the **Event Ticket Booking System**.

## 1. Approved Technology Stack

### Backend (`backend/`)
- **Runtime:** Node.js 24 LTS (see `.nvmrc`)
- **Framework:** Express.js with TypeScript
- **Database & ORM:** PostgreSQL 15 (local Homebrew installation) with Prisma ORM
- **Authentication & Security:** JWT (`jsonwebtoken`), `bcrypt` for password hashing, `cors`
- **Validation & Config:** Zod for request validation, `dotenv` for environment configuration

### Frontend (`frontend/`)
- **Framework & Build:** React, Vite, TypeScript
- **Styling & UI:** Tailwind CSS, shadcn/ui, Lucide React icons
- **Routing, HTTP & State:** React Router, Axios, React Context (for authentication)

### Testing (`backend/` and `frontend/`)
- **Test Runner & Coverage:** Vitest, Vitest Coverage (`@vitest/coverage-v8`)
- **HTTP Integration Testing:** Supertest
- **Database Isolation:** Separate PostgreSQL test database

### Development Tools
- npm (independent `backend/` and `frontend/` packages — no npm workspaces)
- Git
- ESLint & Prettier

### Explicit Prohibitions
- **Do NOT use:** Docker, Docker Compose, Redux, TanStack Query, microservices, npm workspaces, or unnecessary infrastructure.
- **Do NOT** commit credentials, secrets, `.env` files, or sensitive environment variables.
- **Do NOT** introduce functionality outside the assessment requirements.

---

## 2. Architecture & Development Principles

- Keep the application simple, clean, and appropriate for an internship-level assessment.
- Follow separation of concerns using a straightforward **Routes → Controllers → Services → Prisma** architecture:
  - **Routes:** Define HTTP endpoints and attach middleware/validators.
  - **Controllers:** Handle HTTP request parsing and HTTP response formatting; delegate all business logic to services.
  - **Services:** Contain business logic and orchestrate Prisma queries/transactions.
  - **Prisma:** Direct database access via the Prisma client.
- Avoid unnecessary repository abstractions, dependency injection frameworks, and overengineered design patterns.
- Enforce authentication, authorization, input validation, and business rules strictly on the backend.
- Use centralized error handling and consistent API responses.
- Use database transactions (`prisma.$transaction`) for booking and cancellation operations.
- Keep `app.ts` (Express app definition) separate from `server.ts` (HTTP listener) so Supertest can test the app directly without binding a port.

---

## 3. Mandatory TDD Workflow (Red–Green–Refactor)

Follow genuine **Red–Green–Refactor** development for **every** backend business feature:

1. **RED:**
   - Write meaningful failing tests before implementing the feature.
   - Run the test suite and verify the tests fail for the expected reason.
   - Commit the failing tests to Git (`test: ...`).
2. **GREEN:**
   - Implement the minimum correct code required to satisfy the tests.
   - Run the test suite and verify all tests pass.
   - Commit the implementation in a separate Git commit (`feat: ...` or `fix: ...`).
3. **REFACTOR:**
   - Improve code clarity, structure, or maintainability without altering behavior.
   - Re-run the full regression test suite and verify all tests pass.
   - Commit meaningful refactors in a separate Git commit (`refactor: ...`).

### TDD Integrity Rules
- Never fabricate test results.
- Never artificially reconstruct TDD history or write failing tests retrospectively.
- Never weaken valid test assertions just to make tests pass.
- Project scaffolding and infrastructure setup may use normal `chore:` commits.

---

## 4. Git & AI Transparency Conventions

- Use **Conventional Commits** (`chore:`, `test:`, `feat:`, `fix:`, `refactor:`, `docs:`).
- Every AI-assisted commit **must** include an accurate AI co-authorship trailer:
  ```text
  Co-authored-by: Google Antigravity <AI@users.noreply.github.com>
  ```
- Preserve complete, unedited original AI conversation transcripts in the root-level `prompts/` directory (do not summarize, rewrite, or reconstruct them).
- Do not push to a remote repository, rewrite Git history, or deploy without explicit user approval.
- Keep `backend/` and `frontend/` as independent npm applications within the same Git repository.
