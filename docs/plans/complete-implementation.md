> **Big-picture guide, not a spec.** Written early in the project (December 2026) and not necessarily kept up to date.
> Use it for goals, intent, and what's planned next. Where it disagrees with the code or `CLAUDE.md`, they win.

# Playbill — Complete Implementation Plan

**Stack:** Next.js App Router + Drizzle ORM + Postgres (Neon serverless in prod, local Postgres via docker-compose in dev). 100% free hosting (Vercel + Neon free tiers). **Cloudinary** (free tier) for image hosting. **Gemini** (free API key) for AI image processing. Auth.js (NextAuth) — credentials provider (username/password) only in v1. Auth required for writes; NOT built in v1.

## Core design decisions (resolved)

- **Drizzle** ORM (schema in `server/db/schema.ts`), strict TS, migrations via `drizzle-kit`.
- **Framework-agnostic data layer**: all business logic + Drizzle queries live under `server/` with ZERO Next.js imports. `app/api/` route handlers are thin adapters that call `server/services`. Future Express migration = mount same `server/services` under Express routes.
- **No shows table.** Performances are the unit of work. Same-name performances are logically the same show — no separate table needed.
- **Person identity decoupled from billing name:** three levels. `people` is the actual identity across shows (canonical_name). `cast_members` is one person's entry in one performance, with the name, headshot and bio from that playbill. `cast_credits` is one role in the cast list. Handles: two people with the same name in different shows → two `people` rows; same person billed under different names → several `cast_members` → one `people` row. Names are unique within a performance. Linking and splitting people comes later; until then, every new member gets a new person.
- **Multi-user (2 users initially):** `users` table; each user can edit when authed. `seen` tracks which user saw which performance. Vast majority of performances seen by both users. New users added later see past performances as "not seen" (editable).
- **Main job (fast path):** `user → seen → performance → cast_members → person`, with roles in `cast_credits`. Indexes: `cast_members(performance_id, person_id)`, `seen(user_id, performance_id)`.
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

cast_members   -- one person's entry in a performance
- id text pk              -- 8-10 char random alphanumeric
- performance_id text fk  -- performances(id)
- person_id text fk       -- people(id), required (create new person if not provided)
- name_as_billed text not null
- headshot_url text       -- nullable, Cloudinary URL
- bio text                -- nullable
- position int not null default 0  -- order listed, for members without roles yet
- created_at timestamptz
- unique (performance_id, person_id), unique (performance_id, lower(name_as_billed))

cast_credits   -- one role in the cast list
- id text pk              -- 8-10 char random alphanumeric
- cast_member_id text fk  -- cast_members(id)
- role text not null
- billing_order int not null default 0
- is_understudy boolean not null default false  -- true if played as understudy
- performed boolean       -- nullable: true=performed, false=missed, null=unsure (swings)
- created_at timestamptz

people         -- actual person identity (minimal: links cast members together)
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

Create the performance first, then fill in its cast. Each step saves on its own, in any order, and any can be skipped or done later:

| Step      | Input                                                            | Adds to the member                                |
| --------- | ---------------------------------------------------------------- | ------------------------------------------------- |
| Names     | Typed or pasted list, or a photo of any page with the names      | Name                                              |
| Headshots | Photo of the headshot page                                       | Headshot                                          |
| Cast list | Photo of the cast list                                           | Roles and billing order (replaces existing roles) |
| Bios      | Photos of all bio pages together, since a bio can run across two | Bio                                               |

- Every step matches names to the performance's members (`findByName`), and fills in only what it provides. `importCastMembers` and `importCastRoles` in `cast.service.ts` do this.
- **Name not in the cast:** added automatically if the performance has no members yet. Otherwise nothing is saved until the user matches it to a member, confirms it as new, or skips it.
- **Unmatched bios:** grouped together, skipped by default, with one "Skip all" action. The last bio page usually includes people who aren't in the cast.
- **Replacing** an existing headshot, bio or set of roles is shown in review before saving.
- **Headshots:** AI returns only a name and box for each face. The browser crops them from the original photo, with the existing cropper for corrections.
- **Performed:** defaults to yes for everyone. Understudies are only saved when they went on, and the actor they covered is then marked as not performing.
- **Understudies are marked by hand** in the cast form after importing, along with who they covered. A printed playbill lists the regular cast, so the understudy who went on is added by hand. Some shows' website playbills list that night's actual cast, understudies included, but without marking which ones are understudies. Either way, the AI step doesn't try.

All free tiers: Cloudinary (25GB storage, 25GB bandwidth/mo), Gemini (free tier limits), Neon (0.5GB), Vercel (hobby).

## Auth (v1 decision)

NOT built in v1. Schema is ready: `users` table (username, email, password_hash) + `@auth/drizzle-adapter` in `server/auth/adapter.ts`. When ready (Slice 7): NextAuth **credentials provider only** (username/password, bcrypt). No email verification, no Google OAuth in v1. DB sessions, middleware protecting `app/api/*` write routes and `(admin)/*` pages.

## Implementation slices (small, testable, in order)

1. **Scaffold + DB**: init Next.js (CSS Modules, no Tailwind), install deps (drizzle, drizzle-kit, pg, @neondatabase/serverless, zod, bcrypt, dotenv, cloudinary, @google/generative-ai, next-auth). Write `server/db/schema.ts`, `drizzle-kit` generate + migrate against local Postgres. Validate: `drizzle-kit check`, `psql \dt`.
2. **Users**: `server/services/user.service.ts` (create, get by username/email/id) + `app/api/users/route.ts`. Zod validations. Unit test service with real DB.
3. **Performances + Seen CRUD**: `performance.service.ts`, `seen.service.ts` + API routes. Create performance with `seen` records (which users saw it) in same transaction. List/update/delete. Validate: create performance with seen-by users, list by name/date.
4. **Cast credits + People CRUD**: `cast.service.ts`, `person.service.ts` + API. Create credits with/without person link. Link/unlink existing people. Validate: create credit, link to existing person.
5. **Browse + Search UIs**: public pages for actor search, person detail (all credits), performance detail, performance list. Search across cast members and performances. Validate: search returns correct results, detail pages render.
6. **Cloudinary integration**: `image.service.ts` + `/api/images` (signed upload URL generation). Client upload component. Validate: upload image → get Cloudinary URL.

   **Next, in this order:** 7 (auth), 8 and 9 (AI), 10 (linking people). Auth comes before any AI work, so that the AI endpoint is never open to the public. It must also limit who can sign up.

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
8. **Search strategy**: **Resolved** — search `cast_members.name_as_billed` with pg_trgm.
9. **Image hosting**: **Resolved** — Cloudinary free tier.
10. **AI processor**: **Resolved** — Gemini free tier (model TBD).
11. **Workflow**: **Resolved** — upload → AI → human review → DB write; seen integrated in performance creation.
12. **Types + validation**: **Resolved** — single `types/` directory with zod + inferred types.
13. **Merge/split people**: **Resolved** — IN SCOPE (slice 10).
14. **Image flow**: **Resolved** — Cloudinary for cover/headshots; direct-to-Gemini for cast list/bios (TBD per image type).

## Next Action

- Plan is implementation-ready. Switch to implementation agent for **Slice 1: Scaffold + DB**.
