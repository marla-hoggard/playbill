import type { Metadata } from 'next';
import { NotFoundView } from '@/components/layout/not-found-view/not-found-view';

export const metadata: Metadata = { title: 'Performer not found' };

export default function PerformerNotFound() {
  return (
    <NotFoundView
      title="Performer not found"
      backHref="/performers"
      backLabel="See all performers"
    />
  );
}
