import Link from 'next/link';
import type { PerformanceWithSeenBy } from '@/types/performance';
import styles from './performance-row.module.css';

function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatLocation(performance: PerformanceWithSeenBy): string {
  if (performance.state === 'NA') {
    return `${performance.city}, ${performance.country}`;
  }
  return `${performance.city}, ${performance.state}`;
}

interface PerformanceRowProps {
  performance: PerformanceWithSeenBy;
}

export function PerformanceRow({ performance }: PerformanceRowProps) {
  return (
    <Link href={`/performances/${performance.id}`} className={styles.row}>
      <span className={styles.cell}>{formatDate(performance.datePerformed)}</span>
      <span className={styles.cell}>{performance.name}</span>
      <span className={styles.cell}>{formatLocation(performance)}</span>
    </Link>
  );
}
