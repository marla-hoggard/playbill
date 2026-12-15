import { Suspense } from 'react';
import { notFound } from 'next/navigation';
import castService from '@/server/services/cast.service';
import { NotFoundError } from '@/server/errors';
import { PerformerView } from '@/components/performers/performer-view/performer-view';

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

  let performer;
  try {
    performer = await castService.getPerformerById(id);
  } catch (error) {
    if (error instanceof NotFoundError) {
      notFound();
    }
    throw error;
  }

  return <PerformerView performer={performer} />;
}
