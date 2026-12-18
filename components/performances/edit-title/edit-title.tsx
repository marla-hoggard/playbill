'use client';

import Link from 'next/link';
import { confirmLeaving } from '@/components/layout/unsaved-changes';
import styles from './edit-title.module.css';

interface EditTitleProps {
  /** What's being edited, such as "Edit Cast" */
  title: string;
  performanceId: string;
  performanceName: string;
}

/** An edit page's heading, naming the show with a link back to it, the way out once done */
export default function EditTitle({
  title,
  performanceId,
  performanceName,
}: EditTitleProps) {
  return (
    <h1 className={styles.editTitle}>
      {title} <span aria-hidden>–</span>{' '}
      <Link
        href={`/performances/${performanceId}`}
        className={styles.show}
        onNavigate={confirmLeaving}
      >
        {performanceName}
      </Link>
    </h1>
  );
}
