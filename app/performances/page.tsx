import { Suspense } from 'react';
import performanceService from '@/server/services/performance.service';
import { PerformanceRow } from '@/components/performances/performance-row/performance-row';
import styles from './page.module.css';

export default function PerformancesPage() {
  return (
    <Suspense
      fallback={
        <main className={styles.main}>
          <h1 className={styles.title}>Performances</h1>
          <p>Loading...</p>
        </main>
      }
    >
      <PerformanceList />
    </Suspense>
  );
}

async function PerformanceList() {
  const performances = await performanceService.getPerformances();

  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Performances</h1>
      <div className={styles.list}>
        {performances.map((performance) => (
          <PerformanceRow key={performance.id} performance={performance} />
        ))}
      </div>
    </main>
  );
}
