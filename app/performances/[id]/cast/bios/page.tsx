import type { Metadata } from 'next';
import { Suspense } from 'react';
import BioImport from '@/components/performances/bio-import/bio-import';
import { getPerformanceOr404 } from '@/lib/queries';
import { redirectIfNotAuthed } from '@/server/auth/session';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performance = await getPerformanceOr404(id);
  return { title: `Bios for ${performance.name}` };
}

export default function ImportBiosPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <ImportBiosDetail params={params} />
    </Suspense>
  );
}

async function ImportBiosDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  // Signed-out visitors get the read-only performance instead
  await redirectIfNotAuthed(`/performances/${id}`);
  const performance = await getPerformanceOr404(id);

  return (
    <BioImport
      // Starts over from the saved cast whenever the server sends it again
      key={performance.castMembers.map(({ id: memberId, bio }) => `${memberId}:${bio?.length ?? 0}`).join()}
      performanceId={performance.id}
      performanceName={performance.name}
      castMembers={performance.castMembers}
    />
  );
}
