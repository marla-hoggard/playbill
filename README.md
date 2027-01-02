# Playbill

A log of live performances you've seen: each show's date and venue, a cover photo of its playbill, and its cast, with each person's headshot, bio and roles. Every performer gets a page listing every performance they've been in.

Built with Next.js (App Router), Drizzle ORM and Postgres, with images on Cloudinary. It's deployed on Vercel, with Neon for the database.

## Setup

You'll need:

- Node.js, the version in `.nvmrc`
- pnpm, the version in `package.json`. Use only pnpm in this repo, never npm or yarn.
- Docker, for the local database and the tests

```bash
pnpm install
cp .env.example .env
```

In `.env`, set:

- `DATABASE_URL` to `postgres://playbill:playbill@localhost:5432/playbill`, which is the database in `docker-compose.yml`
- the Cloudinary keys, which you need to upload photos. Set `CLOUDINARY_UPLOAD_ROOT` to `playbill-test` locally, so test uploads stay out of the real image folder.

Then start the database, apply the migrations, and run the app:

```bash
docker compose up -d postgres
pnpm db:migrate
pnpm dev
```

The app runs at [http://localhost:3000](http://localhost:3000).

## Commands

| Command             | What it does                                                           |
| ------------------- | ---------------------------------------------------------------------- |
| `pnpm dev`          | Runs the app locally                                                   |
| `pnpm test`         | Runs the tests. Docker must be running: they start their own Postgres. |
| `pnpm lint`         | Lints the code                                                         |
| `pnpm db:generate`  | Writes a migration for changes to `server/db/schema.ts`                |
| `pnpm db:migrate`   | Applies new migrations to the database in `DATABASE_URL`               |
| `pnpm db:seed-cast` | Adds sample performances with overlapping casts, for development only  |

## Where things are

| Folder             | Contents                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------- |
| `app/`             | Pages and routes                                                                              |
| `components/`      | React components. `components/ui/` is the design system, used instead of plain HTML elements. |
| `actions/`         | Server Actions, thin wrappers that call the services                                          |
| `server/services/` | Business logic and database queries, with their tests alongside                               |
| `server/db/`       | Schema, migrations and the database client                                                    |
| `types/`           | Zod schemas and the types inferred from them                                                  |
| `lib/`             | Shared helpers, such as image resizing and cropping                                           |
| `scripts/`         | The migration and seed scripts                                                                |
| `tests/`           | Test setup and shared fixtures                                                                |
| `docs/plans/`      | The original plans: a guide to goals and upcoming work, though parts are out of date          |

`CLAUDE.md` describes the code conventions.

## Deployments and previews

Merging into `main` deploys to production on Vercel, and runs any new migrations against the production database.

Preview deployments are only built for pull requests, so pushing work in progress costs nothing. `.github/workflows/preview.yml` deploys a preview to Vercel when a pull request is opened or reopened, and on every push to it, and comments the link on the pull request. Vercel's own Git deployments are turned off for every branch except `main` (`git.deploymentEnabled` in `vercel.json`). The workflow uses a `VERCEL_TOKEN` repository secret, limited to this Vercel project.

Each preview gets its own copy of the production database: Neon's Vercel integration creates a database branch named `preview/<git branch>`, and the build runs migrations on it. `scripts/migrate.ts` refuses to run if a preview is connected to the production database. When the pull request is merged or closed, `.github/workflows/cleanup-preview-db.yml` deletes the database branch.

Pull requests also run the tests, which `main` requires to pass before merging.
