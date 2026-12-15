# Project Plans

Implementation plans are stored in `/Users/Marla/.local/share/kilo/plans/`:

- `1796751470744-playbill-complete-implementation.md` — Complete implementation plan
- `1796838227197-playbill-crud-implementation-plan.md` — CRUD implementation plan - expanded step 2 of overall plan

**Always read the complete implementation plan first** — it contains all resolved architecture decisions, folder layout, and slice definitions.

This repo uses `pnpm`. Never try to run `npm` or `yarn` commands in this repo.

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
- Usernames stored with original casing, looked up case-insensitively
- IDs: 8-10 char random alphanumeric from `server/db/id.ts`

## UI Conventions

- Avoid plain <input>, <button> etc. Create and use design system components saved in components/ui.
- UI components should be in their own subfolder named for the component, which contains the react file, the css file, and optionally related files.
- Use lucide-react for icons. Import as NameIcon, ex: `import { Drama as DramaIcon } from lucide-react`.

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
- Keep nesting to about 3 levels. If it goes deeper, split it into a separate class.
- Don't build class names with `&` suffixes (`&-title`). That's Sass-only, and it isn't valid native CSS nesting.

## Comments

- Comments are meant to provide long-term clarity to a future dev or agent.
- Comments should not be reactive - a reason why A became B, where A remains in context. They should always be in the context of the latest code without needed to know what it was before.
- Add comments when writing code that is unintuitive, when resolving an unexpected bug or other non-obvious addition, to explain why a piece of code was added or written that. A comment is especially useful if the its likely a future dev/agent would try to modify that code if they didn't know what the comment would have said.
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
- **Route Handlers** = only NextAuth, Cloudinary signed upload, Gemini AI
- Never import `drizzle-orm`/`pg` in `'use client'` files

---

# Output Format

Put self-correction and scratchpad math inside `<details><summary>Reasoning</summary>...</details>`.
Never put open questions ONLY inside `<details>`.

After `</details>`, use these exact sections:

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

# Pacing

- When working from a checklist or a larger prompt, break the work into small, self-contained subtasks and delegate them via the `task` tool rather than doing one giant monolithic pass.
- Do not bundle unrelated features into a single subtask.
- Always remember the boundary of a given task - if you do something incorrectly or without permission, that task -- and only that task -- must be revertible.

# Next.js Docs

- Check `package.json` for the installed `next` version.
- Before using Next.js APIs (routing, `params`/`searchParams`, caching, Server Actions, proxy/middleware), read the matching doc in `node_modules/next/dist/docs/`.
- Start from `node_modules/next/dist/docs/index.md` or `llms.txt` instead of listing all of `node_modules`.
- Skip `pages/` docs; this app uses App Router only.

# React 19, Next.js 16 & Drizzle Rules

- React 19: pass `ref` as a regular prop; do not wrap new components in `forwardRef`.
- Render `<Context value={...}>` instead of `<Context.Provider value={...}>`.
- Keep components Server Components by default; add `'use client'` only for hooks, browser APIs, or interactive UI (like crop controls).
- Never import `drizzle-orm`, `pg`, or `db/` inside `'use client'` files.
- Prefer Server Actions + `useActionState` for mutations instead of adding API routes + `useEffect` fetches; reserve Route Handlers for binary uploads or webhooks.
- In Next.js 16, treat `params` and `searchParams` as async (`await` them); verify signatures in `node_modules/next/dist/docs/`.
- Use `pg` with `drizzle-orm/node-postgres` via `DATABASE_URL` for both local Postgres and Neon; do not wire `@neondatabase/serverless`.
- Cache the `pg.Pool` instance on `globalThis` in non-production environments so `next dev` hot reloads do not exhaust connections.
- Keep `react`, `react-dom`, `@types/react`, and `@types/react-dom` aligned; do not install React 18 shims or `--legacy-peer-deps` without asking.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
