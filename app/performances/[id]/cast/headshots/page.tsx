import type { Metadata } from 'next';
import { Suspense } from 'react';
import HeadshotImport from '@/components/performances/headshot-import/headshot-import';
import { getPerformanceOr404 } from '@/lib/queries';
import { redirectIfNotAuthed } from '@/server/auth/session';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performance = await getPerformanceOr404(id);
  return { title: `Headshots for ${performance.name}` };
}

export default function ImportHeadshotsPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <ImportHeadshotsDetail params={params} />
    </Suspense>
  );
}

async function ImportHeadshotsDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  // Signed-out visitors get the read-only performance instead
  await redirectIfNotAuthed(`/performances/${id}`);
  const performance = await getPerformanceOr404(id);

  return (
    <HeadshotImport
      performanceId={performance.id}
      performanceName={performance.name}
      castMembers={performance.castMembers}
    />
  );
}
