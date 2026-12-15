import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { updatePerformance } from '@/actions/performances';
import { PerformanceForm } from '@/components/performances/performance-form/performance-form';
import performanceService from '@/server/services/performance.service';
import { NotFoundError } from '@/server/errors';

export default function EditPerformancePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <EditPerformanceDetail params={params} />
    </Suspense>
  );
}

async function EditPerformanceDetail({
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

  const initialValues = {
    name: performance.name,
    venue: performance.venue ?? '',
    city: performance.city,
    state: performance.state,
    country: performance.country,
    level: performance.level,
    datePerformed: performance.datePerformed,
    timePerformed: performance.timePerformed,
    seenBy: performance.seenBy.map((s) => s.userId),
  };

  return (
    <PerformanceForm
      key={performance.id}
      initialValues={initialValues}
      action={updatePerformance.bind(null, performance.id)}
      title="Edit Performance"
      subtitle="Update the details of this performance."
      submitLabel="Save changes"
      successTitle="Performance updated"
      errorTitle="Could not update performance"
      cancelHref={`/performances/${performance.id}`}
    />
  );
}
