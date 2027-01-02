@AGENTS.md

# Project Basics

- This repo uses `pnpm`. Never run `npm` or `yarn` commands in it.
- Prettier formats this repo, with the rules in `.prettierrc`. After changing files, run `pnpm exec prettier --write <files>` on the ones you changed.
- The original plans are in `docs/plans/`: `complete-implementation.md` (overall) and `crud-implementation.md` (expands the CRUD steps). Treat them as a big-picture guide to goals and upcoming work, not as fact: parts are outdated. Where they disagree with the code or this file, the code and this file win.

# Architecture Patterns (established during implementation)

## Service Layer Pattern

Services live in `server/services/` and are **framework-agnostic** (zero Next.js imports). They contain business logic + Drizzle queries directly.

**Factory pattern with default export:**

```ts
// server/services/user.service.ts
function createUserService(db: DrizzleDb) {
  const service = { ... };

  return service;
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the default database connection from process.env.DATABASE_URL
 * Use this export for any application code that should connect to the main database
 */
export default createUserService(getDb());

/**
 * Factory function to create a new user service with a custom database connection
 * Use this for testing or multi-tenancy scenarios
 */
export { createUserService };
```

- **Default export** = production singleton using `getDb()` from `server/db/client.ts`
- **Named export `createXService`** = factory for tests (inject test DB)
- Services receive `db` as parameter - no global state
- Bind the returned object to `const service` and `return service;` - reference sibling methods via `service.` (never `this.`)
- No exported service interface - the factory return type is inferred (use `ReturnType<typeof createXService>` when a consumer needs to name it)
- Service methods use method shorthand (`async name(...) { ... }`), not arrow-function properties (arrow callbacks inside method bodies are fine)
- Types from `types/` (Zod schemas with `z.infer`)

## Database Client

`server/db/client.ts` - single source for DB connection:

- `getDb()` - returns singleton (creates from `DATABASE_URL` if needed)
- `setDb(db)` - inject test database
- `Db` - exported DB type (`ReturnType<typeof drizzle<typeof schemaWithRelations>>`)

## Schema Conventions

- **Case-insensitive unique**: `uniqueIndex('name_lower_idx').on(sql`lower(${t.column})`)`
- **Enforce lowercase**: `check('name_lowercase', sql`${t.column} = lower(${t.column})`)`
- Emails always stored lowercase (Zod `.toLowerCase()` + DB check constraint)
- Usernames stored lowercase in `username` (by Better Auth's username plugin + DB check constraint), with the original casing in `displayUsername` for display
- IDs: 8-10 char random alphanumeric from `server/db/id.ts`

## Auth

Better Auth (`server/auth/auth.ts`), username/password, with sessions stored in the database. The auth tables (`users`, `sessions`, `accounts`, `verifications`) must keep the shape Better Auth expects; it checks the Drizzle schema on startup.

- **Sign up is invite-only**: `ALLOWED_SIGNUP_EMAILS` (comma-separated, or `*` for anyone) is checked by Better Auth's `user.validateUserInfo` hook in `server/auth/auth.ts`, which covers every sign in method. Empty or missing means no one can sign up
- **Signed out = read only.** Anyone can view everything; only signed-in users can change data:
  - Every Server Action that writes calls `await redirectIfNotAuthed()` first. Route Handlers that write check `getCurrentUser()` and return 401
  - Edit pages call `redirectIfNotAuthed(parentPath)` inside their `<Suspense>` boundary, so signed-out visitors land on the read-only page (ex: `/performances/[id]/edit` -> `/performances/[id]`)
  - Edit controls (links, buttons) are wrapped in `<IfSignedIn>` from `components/auth/if-signed-in.tsx`, so they aren't rendered for signed-out visitors. Hiding is UI only: the server checks above are what enforce it
- **Read the session only through `server/auth/session.ts`**: `getCurrentUser()` (user or null) and `redirectIfNotAuthed()` (redirects to `/signin`). Use them in Server Components, Server Actions, and Route Handlers. Don't call `auth.api.getSession` elsewhere
- Client Components use `useCurrentUser()` from `components/auth/user-provider.tsx`, inside a `<Suspense>` boundary
- With Cache Components, anything reading the session must render inside `<Suspense>`
- Creating users, passwords, and sessions go through `auth.api.*`, never direct inserts. `user.service.ts` only reads users and updates names
- `users.name` is required by Better Auth and always derived from `firstName` + `lastName`
- Tests: build an instance with `createAuth(testDb)`. Use `insertTestUser` from `tests/utils/fixtures.ts` when a test needs a user but not a password

## UI Conventions

- Avoid plain `<input>`, `<button>`, etc. Create and use design system components saved in `components/ui`.
- UI components should be in their own subfolder named for the component, which contains the react file, the css file, and optionally related files.
- Use `lucide-react` for icons. Import as `NameIcon`, ex: `import { Drama as DramaIcon } from 'lucide-react'`.

### CSS: prefer nesting

Write styles with native CSS nesting, grouping a component's states, modifiers, and child selectors inside its root rule. Don't write flat, repeated selectors.

```css
/* Do */
.card {
  padding: 1rem;

  &:hover { ... }
  &:focus-visible { ... }
  &.active { ... }          /* same element has both classes */

  .title {                  /* descendant */
    font-weight: 600;

    &:active { ... }
  }

  @media (min-width: 768px) {
    padding: 2rem;
  }
}

/* Don't */
.card:hover { ... }
.card.active { ... }
.card .title { ... }
.card .title:active { ... }
```

Rules:

- Use `&` for pseudo-classes and pseudo-elements (`&:hover`, `&::before`) and for compound selectors on the same element (`&.active`).
- A bare nested selector (`.title`) means a descendant of the parent. Use `& > .title` for direct children only.
- Put media and container queries inside the rule they modify, not in a separate block repeating the selector.
- Write media query widths in `px`, not `rem`, unless there's a reason not to.
- Keep nesting to about 3 levels. If it goes deeper, split it into a separate class.
- Don't build class names with `&` suffixes (`&-title`). That's Sass-only, and it isn't valid native CSS nesting.

## Comments

- Comments are meant to provide long-term clarity to a future dev or agent.
- Comments should not be reactive - a reason why A became B, where A remains in context. They should always be in the context of the latest code without needing to know what it was before.
- Add comments when writing code that is unintuitive, when resolving an unexpected bug or other non-obvious addition, to explain why a piece of code was added or written that way. A comment is especially useful if it's likely a future dev/agent would try to modify that code if they didn't know what the comment would have said.
- Never remove existing comments unless they are no longer necessary due directly to the changes you are making. If a change makes them outdated, update the comments to match the latest changes. An example of a comment that is no longer necessary is a TODO comment when you just fulfilled that TODO. Do not edit or delete explanatory comments that are near code you're working on that are still true.

## Test Organization

- **Global setup**: `tests/global-setup.ts` - starts one testcontainers PG per run and migrates a template DB; `tests/setup.ts` clones the template per test file, calls `setDb()`, and truncates before each test
- **Co-located tests**: `server/services/user.service.test.ts` next to source
- **Vitest config**: includes both `**/*.test.ts` from all main directories
- **Test DB**: one container per run; each test file gets its own database cloned from the template
- **Pattern**: each test file imports `getTestDb` from `@/tests/utils/db`, calls it once at the top of the file (`const testDb = getTestDb();`), and uses that constant everywhere: to construct services (`const UserService = createUserService(testDb);`) and for direct queries in tests

## Type/Validation Layer

`types/` directory with Zod schemas:

- `user.ts`: `ZUser`, `ZCreateUserData`, `ZUpdateUserData`
- Export inferred types: `User = z.infer<typeof ZUser>`, `CreateUserData = z.infer<typeof ZCreateUserData>`
- Zod schemas use `Z` prefix; inferred types have no prefix
- Services import and parse with schemas: `ZCreateUserData.parse(data)`
- Avoid Type Coercion unless absolutely necessary. Use proper, well-defined, strict types unless we don't control the type definitions (i.e. third party package/API) and have no better option.
- Similarly, avoid using `!` to get around type errors. This can only be used as a last resort, similar to other type coercion. You may use this operator in test files if needed, but prefer the `assert` package over `!` when `assert` will resolve the issue. More generally, use `assert` in tests when checking something exists/is truthy and then subsequently checking further fields on that value.

## Next.js Integration

- **Server Actions** = mutations (thin wrappers calling services)
- **Server Components** = data fetching (direct service calls)
- **Route Handlers** = only Better Auth (`app/api/auth/[...all]`), Cloudinary signed upload, Gemini AI
- Never import `drizzle-orm`/`pg` in `'use client'` files
- Keep components Server Components by default; add `'use client'` only for hooks, browser APIs, or interactive UI
- Use Server Actions + `useActionState` for mutations, not API routes + `useEffect` fetches
- `params` and `searchParams` are async: `await` them
- Before using Next.js APIs (routing, caching, Server Actions, proxy/middleware), read the matching doc in `node_modules/next/dist/docs/`. Start from `index.md` or `llms.txt` there, and skip `pages/`: this app uses the App Router only

## React and Dependencies

- Pass `ref` as a regular prop; do not wrap new components in `forwardRef`
- Render `<Context value={...}>`, not `<Context.Provider value={...}>`
- Keep `react`, `react-dom`, `@types/react`, and `@types/react-dom` aligned; do not install React 18 shims or use `--legacy-peer-deps` without asking
- Use `pg` with `drizzle-orm/node-postgres` via `DATABASE_URL` for both local Postgres and Neon; do not use `@neondatabase/serverless`

---

# Output Format

When proposing architectural changes, debugging, or outlining next steps, use these exact sections:

## Resolution

- Calls I'm confident enough to make now (max 5 bullets).
- Do not put unsettled choices here.

## Open Tradeoffs

| Topic | Options | Tradeoff                   | My pick | Confidence |
| ----- | ------- | -------------------------- | ------- | ---------- |
| ...   | A vs B  | What breaks or gets harder | A       | low/med    |

Write `None.` if nothing meaningful is unsettled.

## Decisions Needed

- Numbered choices blocking the next step.
- Include what you'll do if I just say `go`.

## Next Action

- Exact files/commands to run next, or `Wait for approval.`
