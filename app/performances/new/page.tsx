import type { Metadata } from 'next';
import { Suspense } from 'react';
import { io } from 'next/cache';
import { createPerformance } from '@/actions/performances';
import { PerformanceForm } from '@/components/performances/performance-form/performance-form';
import type { CreatePerformanceData } from '@/types/performance';
import { redirectIfNotAuthed } from '@/server/auth/session';

export const metadata: Metadata = { title: 'Create performance' };

function todayISO(): string {
  return new Date().toISOString().split('T')[0];
}

export default function NewPerformancePage() {
  return (
    <Suspense fallback={<p>Loading...</p>}>
      <NewPerformanceForm />
    </Suspense>
  );
}

async function NewPerformanceForm() {
  // Signed-out visitors get the read-only list instead
  await redirectIfNotAuthed('/performances');

  // Required for the new Date() call in todayISO() in a server component
  await io();

  const initialValues: Omit<CreatePerformanceData, 'seenBy'> = {
    name: '',
    venue: 'DPAC',
    city: 'Durham',
    state: 'NC',
    country: 'USA',
    level: 'Broadway Tour',
    datePerformed: todayISO(),
    timePerformed: '19:30',
  };

  return (
    <PerformanceForm
      initialValues={initialValues}
      action={createPerformance}
      title="New Performance"
      subtitle="Record the details of a performance you have seen."
      submitLabel="Save performance"
      errorTitle="Could not save performance"
      cancelHref="/performances"
    />
  );
}
