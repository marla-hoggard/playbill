import { cache } from 'react';
import { notFound } from 'next/navigation';
import castService from '@/server/services/cast.service';
import performanceService from '@/server/services/performance.service';
import { NotFoundError } from '@/server/errors';

/**
 * Data loading for pages about a single record: shows the not-found page when it doesn't exist.
 * Wrapped in `cache` so a page and its generateMetadata share one query per request.
 */
export const getPerformanceOr404 = cache((id: string) =>
  orNotFound(performanceService.getPerformanceById(id)),
);

export const getPerformerOr404 = cache((id: string) =>
  orNotFound(castService.getPerformerById(id)),
);

async function orNotFound<T>(query: Promise<T>): Promise<T> {
  try {
    return await query;
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }
}
