import { describe, expect, it } from 'vitest';
import { assertSafeMigrationTarget } from './migration-target';

const PRODUCTION_HOST = 'ep-quiet-sun-123456.us-east-1.aws.neon.tech';
const productionUrl = `postgresql://user:pass@${PRODUCTION_HOST}/neondb?sslmode=require`;
const pooledProductionUrl =
  'postgresql://user:pass@ep-quiet-sun-123456-pooler.us-east-1.aws.neon.tech/neondb';
const previewUrl =
  'postgresql://user:pass@ep-bold-moon-654321.us-east-1.aws.neon.tech/neondb';

const preview = { VERCEL_ENV: 'preview', PRODUCTION_DATABASE_HOST: PRODUCTION_HOST };

describe('assertSafeMigrationTarget', () => {
  it('allows a preview deployment to migrate its own branch', () => {
    expect(() => assertSafeMigrationTarget(previewUrl, preview)).not.toThrow();
  });

  it('stops a preview deployment from migrating production, pooled or direct', () => {
    expect(() => assertSafeMigrationTarget(productionUrl, preview)).toThrow(
      'connected to the production database',
    );
    expect(() => assertSafeMigrationTarget(pooledProductionUrl, preview)).toThrow(
      'connected to the production database',
    );
  });

  it('matches the production host however it was entered', () => {
    const env = {
      VERCEL_ENV: 'preview',
      PRODUCTION_DATABASE_HOST: ' EP-QUIET-SUN-123456-pooler.us-east-1.aws.neon.tech ',
    };
    expect(() => assertSafeMigrationTarget(productionUrl, env)).toThrow(
      'connected to the production database',
    );
  });

  it('requires the production host on preview deployments', () => {
    expect(() =>
      assertSafeMigrationTarget(previewUrl, { VERCEL_ENV: 'preview' }),
    ).toThrow('PRODUCTION_DATABASE_HOST must be set');
  });

  it('allows production, local and other runs', () => {
    expect(() =>
      assertSafeMigrationTarget(productionUrl, { VERCEL_ENV: 'production' }),
    ).not.toThrow();
    expect(() => assertSafeMigrationTarget(productionUrl, {})).not.toThrow();
  });
});
