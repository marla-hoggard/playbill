# Project Plans

Implementation plans are stored in `/Users/Marla/.local/share/kilo/plans/`:

- `1796751470744-playbill-complete-implementation.md` — Complete implementation plan
- `1796838227197-playbill-crud-implementation-plan.md` — CRUD implementation plan - expanded step 2 of overall plan

**Always read the complete implementation plan first** — it contains all resolved architecture decisions, folder layout, and slice definitions.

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
