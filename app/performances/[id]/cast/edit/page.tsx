import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { CastForm } from '@/components/performances/cast-form/cast-form';
import performanceService from '@/server/services/performance.service';
import { NotFoundError } from '@/server/errors';

export default function EditCastPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <EditCastDetail params={params} />
    </Suspense>
  );
}

async function EditCastDetail({ params }: { params: Promise<{ id: string }> }) {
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
    <CastForm
      key={performance.id}
      performanceId={performance.id}
      performanceName={performance.name}
      castList={performance.castList}
    />
  );
}
