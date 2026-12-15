import type { Metadata } from 'next';
import { NotFoundView } from '@/components/layout/not-found-view/not-found-view';

export const metadata: Metadata = { title: 'Page not found' };

export default function NotFound() {
  return (
    <NotFoundView
      title="Page not found"
      backHref="/"
      backLabel="Go to the home page"
    />
  );
}
