import { Suspense } from 'react';
import { io } from 'next/cache';
import { createPerformance } from '@/actions/performances';
import { PerformanceForm } from '@/components/performances/performance-form/performance-form';
import styles from './page.module.css';
import type { CreatePerformanceData } from '@/types/performance';

function todayISO(): string {
  return new Date().toISOString().split('T')[0];
}

export default function NewPerformancePage() {
  return (
    <main className={styles.page}>
      <Suspense fallback={<p>Loading...</p>}>
        <NewPerformanceForm />
      </Suspense>
    </main>
  );
}

async function NewPerformanceForm() {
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
      successTitle="Performance saved"
      errorTitle="Could not save performance"
      cancelHref="/performances"
    />
  );
}
