import type { Metadata } from 'next';
import { Suspense } from 'react';
import Link from 'next/link';
import IfSignedIn from '@/components/auth/if-signed-in';
import performanceService from '@/server/services/performance.service';
import { PerformanceRow } from '@/components/performances/performance-row/performance-row';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Performances' };

export default function PerformancesPage() {
  return (
    <>
      <div className={styles.heading}>
        <h1 className={styles.title}>Performances</h1>
        <IfSignedIn>
          <Link href="/performances/new" className={styles.addLink}>
            Add show
          </Link>
        </IfSignedIn>
      </div>
      <Suspense fallback={<p>Loading...</p>}>
        <PerformanceList />
      </Suspense>
    </>
  );
}

async function PerformanceList() {
  const performances = await performanceService.getPerformances();

  return (
    <div className={styles.list}>
      {performances.map((performance) => (
        <PerformanceRow key={performance.id} performance={performance} />
      ))}
    </div>
  );
}
