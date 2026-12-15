import type { Metadata } from 'next';
import { NotFoundView } from '@/components/layout/not-found-view/not-found-view';

export const metadata: Metadata = { title: 'Performance not found' };

export default function PerformanceNotFound() {
  return (
    <NotFoundView
      title="Performance not found"
      backHref="/performances"
      backLabel="See all performances"
    />
  );
}
