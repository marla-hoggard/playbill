import type { Metadata } from 'next';
import { Suspense } from 'react';
import { getPerformerOr404 } from '@/lib/queries';
import { PerformerView } from '@/components/performers/performer-view/performer-view';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ id: string }>;
}): Promise<Metadata> {
  const { id } = await params;
  const performer = await getPerformerOr404(id);
  return { title: performer.canonicalName };
}

export default function PerformerPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <PerformerDetail params={params} />
    </Suspense>
  );
}

async function PerformerDetail({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const performer = await getPerformerOr404(id);

  return <PerformerView performer={performer} />;
}
