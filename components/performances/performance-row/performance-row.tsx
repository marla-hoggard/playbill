'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Trash2 } from 'lucide-react';
import type { CompletePerformance } from '@/types/performance';
import { DeletePerformanceModal } from './delete-performance-modal';
import styles from './performance-row.module.css';

function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatLocation(performance: CompletePerformance): string {
  if (performance.state === 'NA') {
    return `${performance.city}, ${performance.country}`;
  }
  return `${performance.city}, ${performance.state}`;
}

interface PerformanceRowProps {
  performance: CompletePerformance;
}

export function PerformanceRow({ performance }: PerformanceRowProps) {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  return (
    <div className={styles.rowWrapper}>
      <Link href={`/performances/${performance.id}`} className={styles.row}>
        <span className={styles.cell}>
          {formatDate(performance.datePerformed)}
        </span>
        <span className={styles.cell}>{performance.name}</span>
        <span className={styles.cell}>{formatLocation(performance)}</span>
      </Link>
      <button
        type="button"
        className={styles.deleteButton}
        onClick={() => setIsDeleteModalOpen(true)}
        aria-label={`Delete ${performance.name}`}
      >
        <Trash2 className={styles.trashIcon} size={18} />
      </button>
      {isDeleteModalOpen && (
        <DeletePerformanceModal
          isOpen={isDeleteModalOpen}
          onClose={() => setIsDeleteModalOpen(false)}
          performanceId={performance.id}
          performanceName={performance.name}
        />
      )}
    </div>
  );
}
