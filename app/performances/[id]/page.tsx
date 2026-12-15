import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import performanceService from '@/server/services/performance.service';
import { NotFoundError } from '@/server/errors';
import { PerformanceView } from '@/components/performances/performance-view/performance-view';

export default function PerformancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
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

  return <PerformanceView performance={performance} />;
}
