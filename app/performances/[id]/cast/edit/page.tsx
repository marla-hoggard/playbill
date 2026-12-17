import type { Metadata } from 'next';
import { Suspense } from 'react';
import { CastForm } from '@/components/performances/cast-form/cast-form';
import { getPerformanceOr404 } from '@/lib/queries';
import { redirectIfNotAuthed } from '@/server/auth/session';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performance = await getPerformanceOr404(id);
  return { title: `Edit cast of ${performance.name}` };
}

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
  // Signed-out visitors get the read-only performance instead
  await redirectIfNotAuthed(`/performances/${id}`);
  const performance = await getPerformanceOr404(id);

  return (
    <CastForm
      key={performance.id}
      performanceId={performance.id}
      performanceName={performance.name}
      castMembers={performance.castMembers}
      castList={performance.castList}
    />
  );
}
