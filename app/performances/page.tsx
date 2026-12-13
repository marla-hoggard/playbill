import { Suspense } from 'react';
import performanceService from '@/server/services/performance.service';
import { PerformanceRow } from '@/components/performances/performance-row/performance-row';
import styles from './page.module.css';

export default function PerformancesPage() {
  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Performances</h1>
      <Suspense fallback={<p>Loading...</p>}>
        <PerformanceList />
      </Suspense>
    </main>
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
