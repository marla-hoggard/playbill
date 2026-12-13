import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import performanceService from '@/server/services/performance.service';
import { NotFoundError } from '@/server/errors';
import { PerformanceView } from '@/components/performances/performance-view/performance-view';
import styles from './page.module.css';

export default function PerformancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense
      fallback={
        <main className={styles.page}>
          <p>Loading...</p>
        </main>
      }
    >
      <PerformanceDetail params={params} />
    </Suspense>
  );
}

async function PerformanceDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  let performance;
  try {
    performance = await performanceService.getPerformanceById(id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  return (
    <main className={styles.page}>
      <PerformanceView performance={performance} />
    </main>
  );
}
