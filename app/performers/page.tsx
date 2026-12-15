import type { Metadata } from 'next';
import { Suspense } from 'react';
import castService from '@/server/services/cast.service';
import { PerformerRow } from '@/components/performers/performer-row/performer-row';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Performers' };

export default function PerformersPage() {
  return (
    <>
      <h1 className={styles.title}>Performers</h1>
      <Suspense fallback={<p>Loading...</p>}>
        <PerformerList />
      </Suspense>
    </>
  );
}

async function PerformerList() {
  const performers = await castService.getPerformers();

  if (performers.length === 0) {
    return <p className={styles.empty}>No performers have been added yet.</p>;
  }

  return (
    <ul className={styles.list}>
      {performers.map((performer) => (
        <PerformerRow key={performer.id} performer={performer} />
      ))}
    </ul>
  );
}
