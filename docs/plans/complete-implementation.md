> **Big-picture guide, not a spec.** Written early in the project (December 2026) and not necessarily kept up to date.
> Use it for goals, intent, and what's planned next. Where it disagrees with the code or `CLAUDE.md`, they win.

# Playbill — Complete Implementation Plan

**Stack:** Next.js App Router + Drizzle ORM + Postgres (Neon serverless in prod, local Postgres via docker-compose in dev). 100% free hosting (Vercel + Neon free tiers). **Cloudinary** (free tier) for image hosting. **Gemini** (free API key) for AI image processing. Auth.js (NextAuth) — credentials provider (username/password) only in v1. Auth required for writes; NOT built in v1.

## Core design decisions (resolved)

- **Drizzle** ORM (schema in `server/db/schema.ts`), strict TS, migrations via `drizzle-kit`.
- **Framework-agnostic data layer**: all business logic + Drizzle queries live under `server/` with ZERO Next.js imports. `app/api/` route handlers are thin adapters that call `server/services`. Future Express migration = mount same `server/services` under Express routes.
- **No shows table.** Performances are the unit of work. Same-name performances are logically the same show — no separate table needed.
- **Person identity decoupled from billing name:** `cast_credits.name_as_billed` is how the person was credited in a performance; `cast_credits.person_id` (FK) links to `people` (actual identity: canonical_name). Handles: two people same name → two `people` rows; same person billed under different names → multiple `cast_credits` → one `people` row. Manual linking at cast-entry time (headshot/bio comparison) supported but not built in v1.
- **Multi-user (2 users initially):** `users` table; each user can edit when authed. `seen` tracks which user saw which performance. Vast majority of performances seen by both users. New users added later see past performances as "not seen" (editable).
- **Main job (fast path):** `user → seen → performance → cast_credits → person`. Indexes: `cast_credits(person_id, performance_id)`, `seen(user_id, performance_id)`.
- **Auth (v1):** Username/password only (credentials provider). Email collected at signup but NOT verified. No Google OAuth in v1. NextAuth credentials provider + bcrypt.
- **ID strategy:** All primary keys use 8-10 character random alphanumeric strings (lowercase, excluding 0/o/1/i/l for URL safety). Generated in application code (not DB defaults). Survives edits, not a hash/slug, MongoDB-compatible. Drizzle type: `text` with `id` column, custom generator in `server/db/id.ts`.
- **Image hosting:** Cloudinary free tier. Upload from client → Cloudinary → store Cloudinary URLs in DB.
- **AI processing:** Gemini (free tier). Accept playbill images (cover, headshots, cast list, bios) → return structured JSON with cropping coordinates + extracted data. Human-in-the-loop confirmation UI before DB write. **Image flow TBD:** may send images directly from browser to Gemini (bypassing Cloudinary for some image types) based on performance/size/token analysis.
- **FE state:** Jotai atoms in `lib/state/` for global/client state (added when needed).
- **Styling:** CSS Modules (no Tailwind). `components/**/*.module.css` co-located with components.
- **Validation + Types:** Zod schemas in `types/` with inferred TS types (`z.infer<typeof schema>`). Single source of truth for validation + types.

## Data model (Drizzle schema) — **AGREED**

```
users
- id text pk              -- 8-10 char random alphanumeric (lowercase, no 0/o/1/i/l)
- username text unique    -- for username/password login
- email text unique       -- collected at signup, not verified in v1
- first_name text
- last_name text
- password_hash text      -- bcrypt hash (username/pw only in v1)
- created_at timestamptz
- updated_at timestamptz

performances   -- "I saw this specific mounting at a specific moment in time"
- id text pk              -- 8-10 char random alphanumeric
- name text not null      -- show name (e.g., "Hamilton")
- venue text              -- optional, defaults to "DPAC" in UI
- city text not null      -- required, defaults to "Durham" in UI
- state text not null     -- required, defaults to "NC" in UI
- country text not null   -- required, defaults to "USA" in UI
- date_performed date not null    -- required date
- time_performed time     -- nullable time (unknown = null)
- image_url text          -- nullable, playbill cover image (added later)
- created_at timestamptz
- updated_at timestamptz

cast_credits   -- the credit as it appeared in a performance
- id text pk              -- 8-10 char random alphanumeric
- performance_id text fk  -- performances(id)
- name_as_billed text not null
- role text not null
- person_id text fk       -- people(id), required (create new person if not provided)
- billing_order int not null default 0
- bio text                -- nullable, playbill-specific bio for this credit
- is_understudy boolean not null default false  -- true if played as understudy
- performed boolean       -- nullable: true=performed, false=missed, null=unsure (swings)
- headshot_url text       -- Cloudinary URL for headshot (added when Cloudinary integrated)
- created_at timestamptz

people         -- actual person identity (minimal: links cast credits together)
- id text pk              -- 8-10 char random alphanumeric
- canonical_name text     -- primary name for display
- created_at timestamptz
- updated_at timestamptz

seen           -- "user saw this performance" (review out of scope v1)
- id text pk                      -- 8-10 char random alphanumeric
- user_id text fk                 -- users(id)
- performance_id text fk          -- performances(id)
- review text                     -- nullable, user's review/notes
- rating text                     -- nullable, enum: '1','2a','2b','3','4','CATS'
- created_at timestamptz
- updated_at timestamptz

indexes:
- cast_credits(person_id, performance_id)
- cast_credits(performance_id)
- cast_credits(name_as_billed)              -- for prefix/fuzzy search (pg_trgm)
- seen(user_id, performance_id) unique      -- one person can't see the exact same performance more than once
- performances(date_performed)              -- for date-range queries
- performances(name)                        -- for finding same-name performances
```

## Folder layout

```
playbill/
├── app/                          # Next.js framework layer ONLY
│   ├── (public)/
│   │   ├── page.tsx              # home / actor search
│   │   ├── actors/[personId]/page.tsx
│   │   └── performances/[id]/page.tsx
│   ├── (auth)/signin/page.tsx
│   ├── (admin)/                  # protected routes (require auth)
│   │   ├── page.tsx              # dashboard
│   │   ├── performances/
│   │   │   ├── new/page.tsx      # multi-step: upload → AI → confirm → save
│   │   │   └── [id]/edit/page.tsx
│   │   ├── actors/               # person management (link/split/merge)
│   │   └── layout.tsx            # auth check
│   ├── api/                      # thin route handlers -> server/services
│   │   ├── performances/route.ts
│   │   ├── cast/route.ts
│   │   ├── people/route.ts
│   │   ├── images/route.ts       # Cloudinary signed upload proxy
│   │   ├── ai/route.ts           # Gemini processing endpoint
│   │   └── auth/[...nextauth]/route.ts
│   ├── layout.tsx
│   ├── globals.css
│   └── middleware.ts
├── components/                   # UI (ui/, actors/, performances/, forms/, upload/, ai-review/)
│   └── **/*.module.css           # CSS Modules co-located
├── lib/                          # thin framework glue
│   ├── db.ts                     # re-export drizzle client from server/db
│   ├── auth.ts                   # NextAuth config (v1 stub)
│   ├── cloudinary.ts             # Cloudinary client + signed upload helpers
│   ├── gemini.ts                 # Gemini client + prompt templates
│   └── state/                    # Jotai atoms for global/client state (added when needed)
├── server/                       # framework-agnostic backend (NO Next imports)
│   ├── db/
│   │   ├── schema.ts             # drizzle schema (+ relations)
│   │   ├── index.ts              # drizzle client / pool
│   │   └── migrations/
│   ├── services/                 # business logic
│   │   ├── user.service.ts
│   │   ├── performance.service.ts
│   │   ├── cast.service.ts
│   │   ├── person.service.ts
│   │   ├── seen.service.ts
│   │   ├── image.service.ts      # Cloudinary upload/delete
│   │   └── ai.service.ts         # Gemini prompt/response handling
│   └── auth/
│       └── adapter.ts            # @auth/drizzle-adapter wiring
├── types/                        # zod schemas + inferred TS types (shared by api + services)
├── docker-compose.yml            # local Postgres for dev
├── .env.example
├── package.json
├── tsconfig.json
├── drizzle.config.ts
└── next.config.js
```

## Expected workflow (AI-assisted playbill entry)

1. **Upload** — User drags/drops playbill images (cover, headshots page, cast list, bio pages) on `/admin/performances/new`
2. **Image handling** — Based on image type/size: upload to Cloudinary (cover, headshots) OR send directly to Gemini (cast list, bios) for token efficiency
3. **AI Processing** — Call Gemini with images + prompt → returns structured JSON:
   - `performance`: {name, venue, city, state, country, date_performed, time_performed}
   - `cast`: [{name_as_billed, role, billing_order, headshot_crop, bio, is_understudy, performed}]
4. **Review UI** — Render AI proposals in editable form. User confirms/edits each field, adjusts crops, links/unlinks people
5. **Submit** — On confirm, write `performance`, `cast_credits`, `people` (create or link), `seen` (who saw it) in transaction
6. **Seen** — Integrated into performance creation; user selects which users saw this performance

All free tiers: Cloudinary (25GB storage, 25GB bandwidth/mo), Gemini (free tier limits), Neon (0.5GB), Vercel (hobby).

## Auth (v1 decision)

NOT built in v1. Schema is ready: `users` table (username, email, password_hash) + `@auth/drizzle-adapter` in `server/auth/adapter.ts`. When ready (Slice 7): NextAuth **credentials provider only** (username/password, bcrypt). No email verification, no Google OAuth in v1. DB sessions, middleware protecting `app/api/*` write routes and `(admin)/*` pages.

## Implementation slices (small, testable, in order)

1. **Scaffold + DB**: init Next.js (CSS Modules, no Tailwind), install deps (drizzle, drizzle-kit, pg, @neondatabase/serverless, zod, bcrypt, dotenv, cloudinary, @google/generative-ai, next-auth). Write `server/db/schema.ts`, `drizzle-kit` generate + migrate against local Postgres. Validate: `drizzle-kit check`, `psql \dt`.
2. **Users**: `server/services/user.service.ts` (create, get by username/email/id) + `app/api/users/route.ts`. Zod validations. Unit test service with real DB.
3. **Performances + Seen CRUD**: `performance.service.ts`, `seen.service.ts` + API routes. Create performance with `seen` records (which users saw it) in same transaction. List/update/delete. Validate: create performance with seen-by users, list by name/date.
4. **Cast credits + People CRUD**: `cast.service.ts`, `person.service.ts` + API. Create credits with/without person link. Link/unlink existing people. Validate: create credit, link to existing person.
5. **Browse + Search UIs**: public pages for actor search, person detail (all credits), performance detail, performance list. Search across cast credits and performances. Validate: search returns correct results, detail pages render.
6. **Cloudinary integration**: `image.service.ts` + `/api/images` (signed upload URL generation). Client upload component. Validate: upload image → get Cloudinary URL.
7. **Auth**: wire NextAuth credentials provider, sign in page, middleware, session. Protect write routes. Validate: authenticated user can access admin routes.
8. **AI processing (Gemini)**: `ai.service.ts` + `/api/ai` endpoint. Prompt templates for each image type. Validate: send test images → parse structured JSON.
9. **Admin upload flow**: `/admin/performances/new` multi-step page: upload → AI → review → save. Wire all services together. Validate: full playbill entry end-to-end.
10. **Person merge/split**: `person.service.ts` merge/split methods + admin UI (`/admin/actors`). Validate: merge two people, split one person into two.

## Validation / gates

- `drizzle-kit check` passes; migrations apply cleanly to local Postgres.
- `tsc --noEmit` passes.
- Each slice has a small test (service-level, against real test DB) before the next slice starts.
- Lint (`next lint`) clean on each slice.

## Out of scope (explicitly not in initial launch)

- Email verification, password reset, Google OAuth
- Background job processing (all AI is synchronous in request)

## Open questions (resolved)

1. **Schema approval**: **Resolved** — data model matches requirements (see above).
2. **`seen` unique constraint**: **Resolved** — unique on `(user_id, performance_id)`.
3. **Performance name deduplication**: **Resolved** — no `shows` table.
4. **Two-user assumption**: **Resolved** — schema supports N users, seed 2.
5. **ID strategy**: **Resolved** — 8-10 char random alphanumeric.
6. **Auth v1**: **Resolved** — username/password only, NOT built in v1 (slice 7).
7. **Rating enum**: **Resolved** — nullable text enum (skip in v1 if complex).
8. **Search strategy**: **Resolved** — search `cast_credits.name_as_billed` with pg_trgm.
9. **Image hosting**: **Resolved** — Cloudinary free tier.
10. **AI processor**: **Resolved** — Gemini free tier (model TBD).
11. **Workflow**: **Resolved** — upload → AI → human review → DB write; seen integrated in performance creation.
12. **Types + validation**: **Resolved** — single `types/` directory with zod + inferred types.
13. **Merge/split people**: **Resolved** — IN SCOPE (slice 10).
14. **Image flow**: **Resolved** — Cloudinary for cover/headshots; direct-to-Gemini for cast list/bios (TBD per image type).

## Next Action

- Plan is implementation-ready. Switch to implementation agent for **Slice 1: Scaffold + DB**.
