import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getPerformanceOr404 } from '@/lib/queries';
import { PerformanceView } from '@/components/performances/performance-view/performance-view';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performance = await getPerformanceOr404(id);
  return { title: performance.name };
}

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
  const performance = await getPerformanceOr404(id);

  return <PerformanceView performance={performance} />;
}
