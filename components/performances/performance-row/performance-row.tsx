'use client';

import { useState } from 'react';
import Link from 'next/link';
import IfSignedIn from '@/components/auth/if-signed-in';
import { Trash2 } from 'lucide-react';
import type { CompletePerformance } from '@/types/performance';
import { ShowCover } from '@/components/performances/show-cover/show-cover';
import { formatDate, formatLocation } from '@/lib/format';
import { DeletePerformanceModal } from './delete-performance-modal';
import styles from './performance-row.module.css';

interface PerformanceRowProps {
  performance: CompletePerformance;
}

export function PerformanceRow({ performance }: PerformanceRowProps) {
  const [isDeleteModalOpen, setIsDeleteModalOpen] = useState(false);

  return (
    <div className={styles.rowWrapper}>
      <Link href={`/performances/${performance.id}`} className={styles.row}>
        <ShowCover
          imageUrl={performance.imageUrl}
          alt=""
          className={styles.cover}
        />
        <span className={styles.name}>{performance.name}</span>
        <span>{formatLocation(performance)}</span>
        <span className={styles.date}>
          {formatDate(performance.datePerformed)}
        </span>
      </Link>
      <IfSignedIn>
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
      </IfSignedIn>
    </div>
  );
}
