/**
 * Preview deployments run migrations on their own Neon branch, which Neon's Vercel integration
 * creates for each deployment. Preview's other database settings point at the main Neon branch,
 * which is production, so a preview whose branch is missing would otherwise migrate production
 * with unreviewed code.
 *
 * Throws if a preview deployment is about to migrate the production database. Does nothing outside
 * preview deployments.
 */
export function assertSafeMigrationTarget(
  databaseUrl: string,
  env: Record<string, string | undefined>,
): void {
  if (env.VERCEL_ENV !== 'preview') return;

  const productionHost = env.PRODUCTION_DATABASE_HOST;
  if (!productionHost) {
    throw new Error(
      'PRODUCTION_DATABASE_HOST must be set for preview deployments, so they can check they are not migrating production',
    );
  }
  if (getEndpointId(new URL(databaseUrl).hostname) === getEndpointId(productionHost)) {
    throw new Error(
      'This preview deployment is connected to the production database. Check that Neon created a branch for it.',
    );
  }
}

/**
 * Neon's pooled and direct hosts for one branch differ only by `-pooler` in the first label
 * (`ep-name-123-pooler.region...` and `ep-name-123.region...`), so compare without it.
 * Each branch has its own endpoint.
 */
function getEndpointId(host: string): string {
  const [firstLabel] = host.trim().toLowerCase().split('.');
  return firstLabel.replace(/-pooler$/, '');
}
