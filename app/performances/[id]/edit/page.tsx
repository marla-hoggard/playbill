import type { Metadata } from 'next';
import { Suspense } from 'react';
import { updatePerformance } from '@/actions/performances';
import { PerformanceForm } from '@/components/performances/performance-form/performance-form';
import { getPerformanceOr404 } from '@/lib/queries';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performance = await getPerformanceOr404(id);
  return { title: `Edit ${performance.name}` };
}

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
  const performance = await getPerformanceOr404(id);

  const initialValues = {
    name: performance.name,
    venue: performance.venue ?? '',
    city: performance.city,
    state: performance.state,
    country: performance.country,
    level: performance.level,
    datePerformed: performance.datePerformed,
    timePerformed: performance.timePerformed,
    imageUrl: performance.imageUrl,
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
      errorTitle="Could not update performance"
      cancelHref={`/performances/${performance.id}`}
    />
  );
}
