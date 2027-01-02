> **Big-picture guide, not a spec.** Written early in the project (December 2026) and not kept up to date.
> Use it for goals, intent, and what's planned next. Where it disagrees with the code or `CLAUDE.md`, they win.

# Playbill CRUD Implementation Plan (aligned with Complete Implementation Plan)

## Overview

Build vertical slices of CRUD functionality with tests for each slice. Uses a real PostgreSQL test database that's created/destroyed per test run.

## Architecture (Canonical Next.js 16 + Complete Implementation Plan)

```
┌─────────────────────────────────────────────────────────────────┐
│                    Next.js App Layer                            │
│  Server Components (data fetching)  │  Server Actions (mutations)│
│  app/(public)/, app/(admin)/        │  server/actions/          │
│  + Client Components (useActionState)                                       │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Service Layer (Framework-Agnostic)           │
│  server/services/                                               │
│  user.service.ts, performance.service.ts, cast.service.ts,     │
│  person.service.ts, seen.service.ts, image.service.ts,         │
│  ai.service.ts                                                  │
│  - Pure TypeScript, NO Next.js imports                          │
│  - Business logic + Drizzle queries directly                    │
│  - Future Express migration = mount same services under routes  │
└────────────────────────┬────────────────────────────────────────┘
                         │
                         ▼
┌─────────────────────────────────────────────────────────────────┐
│                    Database (PostgreSQL via Drizzle)            │
│  server/db/schema.ts, server/db/index.ts (pool + client)       │
└─────────────────────────────────────────────────────────────────┘
```

**API Routes (Route Handlers) — ONLY for:**

1. `app/api/auth/[...nextauth]/route.ts` — NextAuth catch-all
2. `app/api/images/route.ts` — Cloudinary signed upload proxy (binary upload)
3. `app/api/ai/route.ts` — Gemini processing endpoint (webhook-style)

**No REST CRUD routes** — Server Components call services directly for reads; Server Actions call services for writes.

**Key principles:**

- Services contain **business logic + Drizzle queries directly** — no separate repository abstraction
- Services are **framework-agnostic** — zero Next.js imports in `server/`
- Server Components fetch data by importing services directly
- Server Actions (`useActionState`) call services for mutations
- `server/auth/adapter.ts` wires `@auth/drizzle-adapter` for NextAuth

---

## Phase 0: Test Infrastructure Setup

### Task 0.1: Add test dependencies

- Install `vitest`, `@vitest/coverage-v8`, `testcontainers`, `@testcontainers/postgresql`, `@types/pg`, `bcryptjs`, `@types/bcryptjs`
- Add test scripts to package.json: `test`, `test:watch`, `test:coverage`

### Task 0.2: Create test database utilities

- `tests/utils/db.ts` - Test container setup/teardown using testcontainers
- `tests/utils/fixtures.ts` - Test data factories
- `tests/setup.ts` - Vitest global setup/teardown

### Task 0.3: Configure vitest

- `vitest.config.ts` - Configure for Node environment, coverage, test timeout (60s for container startup)

---

### Testcontainers: What, Why, Alternatives

**What it does:** Programmatically starts real Docker containers (PostgreSQL, Redis, etc.) for testing. Each test file gets a fresh database instance.

**Why we chose it:**

- **Real PostgreSQL** — catches SQL errors, index issues, constraint violations, trigram search behavior
- **Isolation** — no test pollution, parallel test runs safe
- **Matches production** — same version, same extensions, same behavior
- **No shared state** — each test file = fresh DB = deterministic tests

**Alternatives considered:**

| Option                      | Pros                            | Cons                                          | Verdict                 |
| --------------------------- | ------------------------------- | --------------------------------------------- | ----------------------- |
| **testcontainers** (chosen) | Real PG, isolated, matches prod | Slower startup (~2-3s), needs Docker          | ✅ Best for correctness |
| **Shared test DB**          | Fast, simple                    | Flaky, race conditions, hard to parallelize   | ❌                      |
| **SQLite**                  | Fast, no Docker                 | Different dialect, no trigram, no PG features | ❌                      |
| **Mock DB (pg-mem, etc.)**  | Fast, no Docker                 | Doesn't catch real SQL errors                 | ❌                      |
| **Drizzle schema push**     | Fast                            | Doesn't test migrations                       | ⚠️ Dev only             |

**Implementation pattern:**

```typescript
// tests/utils/db.ts
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool } from 'pg';
import * as schema from '@/server/db/schema';

export interface TestDb {
  db: ReturnType<typeof drizzle>;
  pool: Pool;
  container: PostgreSqlContainer;
  cleanup: () => Promise<void>;
  truncate: () => Promise<void>;
}

export async function createTestDb(): Promise<TestDb> {
  const container = await new PostgreSqlContainer('postgres:18')
    .withDatabase('playbill_test')
    .withUsername('test')
    .withPassword('test')
    .start();

  const pool = new Pool({ connectionString: container.getConnectionUri() });
  const db = drizzle(pool, { schema });

  await migrate(db, { migrationsFolder: './server/db/migrations' });

  const truncate = async () => {
    await pool.query(`TRUNCATE TABLE ${Object.keys(schema).join(', ')} RESTART IDENTITY CASCADE`);
  };

  return {
    db,
    pool,
    container,
    cleanup: () => container.stop(),
    truncate,
  };
}
```

---

## Phase 1: User Service (Slice 2 from Complete Plan)

### Task 1.1: User service

- `server/services/user.service.ts` - create, getById, getByUsername, getByEmail, getAll, update, delete
- Uses bcrypt for password hashing
- Direct Drizzle queries (no repository layer)

### Task 1.2: User service tests

- `tests/user.service.test.ts` - Unit tests against real test DB

---

## Phase 2: Performance + Seen Services (Slice 3 from Complete Plan)

### Task 2.1: Performance service

- `server/services/performance.service.ts` — step-based methods:
  - `createPerformance(meta, viewerUserIds)` — inserts `performances` + `seen` rows (null review/rating) in one tx; returns performanceId
  - `getById`, `getAll` (pagination/sort), `search`, `update`, `delete`
  - `updateSeenReview(userId, performanceId, {rating, review})` — updates the acting user's seen row (final review step)

### Task 2.2: Seen service

- `server/services/seen.service.ts` - create, getByUserId, getByPerformanceId, delete

### Task 2.3: Performance + Seen service tests

- `tests/performance.service.test.ts` - CRUD, pagination, sort, search by name/date/venue/city
- `tests/seen.service.test.ts` - CRUD

---

## Phase 3: Cast Credits + People Services (Slice 4 from Complete Plan)

### Task 3.1: Cast service

- `server/services/cast.service.ts` — step-aware methods:
  - `addCast(performanceId, entries[])` — only valid when zero credits exist; reject (throw) if credits already present; resolves/creates people; inserts credits in one tx
  - `replaceCast(performanceId, entries[], { confirmReplace })` — explicit edit-flow; requires `confirmReplace: true`; deletes existing credits then inserts
  - Per-row helpers: `addCastCredit`, `removeCastCredit`, `updateCastCredit`
  - `getByPerformanceId`
- Handles person find-or-create logic (create new person if person_id not provided; match by canonical_name case-insensitively, allow optional personId override)

### Task 3.2: Person service

- `server/services/person.service.ts` - create, getById, getAll, search (trigram on canonical_name), getCredits (performances + roles), merge, split

### Task 3.3: Cast + Person service tests

- `tests/cast.service.test.ts`
- `tests/person.service.test.ts`

---

## Phase 4: Auth (Slice 7 from Complete Plan) — NextAuth v5 Beta

### Task 4.1: NextAuth configuration

- `server/auth/config.ts` - NextAuth v5 config with credentials provider
- JWT strategy with httpOnly cookies
- Callbacks: jwt, session, authorized

### Task 4.2: Drizzle adapter

- `server/auth/adapter.ts` - `@auth/drizzle-adapter` wiring to our schema

### Task 4.3: Auth API route

- `app/api/auth/[...nextauth]/route.ts` - NextAuth catch-all route

### Task 4.4: Auth middleware

- `app/middleware.ts` - Protect `(admin)/*` pages and write API routes

### Task 4.5: Sign in page

- `app/(auth)/signin/page.tsx` - Username/password form

### Task 4.6: Auth tests

- `tests/auth.test.ts` - Integration tests with real test DB

---

## Phase 5: Server Actions (Thin Wrappers for Mutations)

### Task 5.1: Performance Server Actions

- `server/actions/performances.ts` - createPerformance, updatePerformance, deletePerformance, addSeenToPerformance, removeSeenFromPerformance, updateSeenReview
- Use `useActionState` pattern, call PerformanceService + SeenService

### Task 5.2: Cast Server Actions

- `server/actions/cast.ts` - addCastToPerformance, replaceCastForPerformance, addCastCredit, updateCastCredit, deleteCastCredit

### Task 5.3: Person Server Actions

- `server/actions/people.ts` - createPerson, linkPersonToCredit, unlinkPersonFromCredit, mergePeople, splitPerson

### Task 5.4: Server Action tests

- `tests/actions.test.ts` - Integration tests calling actions with test DB

---

## Phase 6: Public Browse + Search UIs (Slice 5 from Complete Plan)

### Task 6.1: Performance list page

- `app/(public)/page.tsx` - Home / actor search (Server Component calling services)
- `app/(public)/performances/[id]/page.tsx` - Performance detail (Server Component)

### Task 6.2: Person pages

- `app/(public)/actors/[personId]/page.tsx` - Person detail with all credits (Server Component)

### Task 6.3: Search functionality

- Search across cast_members.name_as_billed (pg_trgm) and performances

---

## Phase 7: Admin UI (Protected Routes)

### Task 7.1: Admin layout + dashboard

- `app/(admin)/layout.tsx` - Auth check (middleware + session)
- `app/(admin)/page.tsx` - Dashboard

### Task 7.2: Performance CRUD UI

- `app/(admin)/performances/new/page.tsx` - Multi-step: upload → AI → confirm → save (Client Components using Server Actions)
- `app/(admin)/performances/[id]/edit/page.tsx`

### Task 7.3: Person management UI

- `app/(admin)/actors/` - Link/split/merge people

---

## Phase 8: Cloudinary + AI (Slices 6, 8, 9)

### Task 8.1: Image service + API route

- `server/services/image.service.ts` - Cloudinary upload/delete
- `app/api/images/route.ts` - Signed upload URL generation (Route Handler for binary upload)

### Task 8.2: AI service + API route

- `server/services/ai.service.ts` - Gemini prompt/response handling
- `app/api/ai/route.ts` - Gemini processing endpoint (Route Handler for webhook-style)

### Task 8.3: Admin upload flow

- Wire all services together in multi-step page

---

## Dependencies Between Phases

```
Phase 0 (Test Infra)
    │
    ├──→ Phase 1 (User Service)
    │
    ├──→ Phase 2 (Performance + Seen Services)
    │
    ├──→ Phase 3 (Cast + Person Services)
    │
    ├──→ Phase 4 (Auth/NextAuth)
    │
    ├──→ Phase 5 (Server Actions)
    │
    ├──→ Phase 6 (Public UIs - Server Components)
    │
    ├──→ Phase 7 (Admin UIs - Client Components + Server Actions)
    │
    └──→ Phase 8 (Cloudinary + AI - Route Handlers + Services)
```

---

## Next Steps

1. **Confirm test infrastructure approach** - testcontainers with real PG per test run?
2. **Confirm NextAuth v5 beta** - Accept beta for modern patterns?
3. **Start Phase 0** - Set up vitest + testcontainers

---

## Decisions Made (from Complete Implementation Plan)

| Topic          | Decision                                                                                                                         | Rationale                                                       |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------- |
| Architecture   | `server/services/` with Drizzle directly                                                                                         | Framework-agnostic, no repository abstraction needed            |
| Auth           | NextAuth v5 beta, credentials provider                                                                                           | Modern, maintained, integrates with Next.js 16                  |
| Test DB        | testcontainers + real PG per test file                                                                                           | Correctness > speed; catches real SQL issues                    |
| API Style      | Server Components (reads) + Server Actions (writes)                                                                              | Next.js 16 canonical pattern; `useActionState` for mutations    |
| Route Handlers | Only NextAuth, Cloudinary signed upload, Gemini AI                                                                               | Binary uploads + webhooks per Next.js 16 best practice          |
| Auth timing    | Slice 7 (after core CRUD)                                                                                                        | Core data layer works without auth first                        |
| ID strategy    | 8-10 char random alphanumeric                                                                                                    | URL-safe, MongoDB-compatible, generated in app code             |
| Image hosting  | Cloudinary free tier                                                                                                             | 25GB storage/bandwidth free                                     |
| AI processor   | Gemini free tier                                                                                                                 | Free tier available                                             |
| Workflow       | Upload → AI → human review → DB write                                                                                            | Human-in-the-loop for accuracy                                  |
| Workflow       | Step-based performance creation: (1) metadata + seen, (2) add cast, (3) optional review/rating                                   | Smaller payloads, recoverable partial progress, matches real UX |
| Cast safety    | `addCast` rejects if credits exist; `replaceCast` requires `confirmReplace: true`                                                | Prevents accidental full cast replacement                       |
| People dedup   | Match by `canonical_name` (case-insensitive) with optional explicit `personId` override; unique index on `lower(canonical_name)` | Safer merges with escape hatch                                  |
