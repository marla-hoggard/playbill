import Link from 'next/link';
import type { PerformerSummary } from '@/types/performer';
import Headshot from '@/components/ui/Headshot/headshot';
import { formatDate } from '@/lib/format';
import styles from './performer-row.module.css';

interface PerformerRowProps {
  performer: PerformerSummary;
}

export function PerformerRow({ performer }: PerformerRowProps) {
  return (
    <li className={styles.row}>
      <Headshot
        name={performer.canonicalName}
        imageUrl={performer.headshotUrl}
        alt=""
      />
      <div className={styles.content}>
        <Link href={`/performers/${performer.id}`} className={styles.name}>
          {performer.canonicalName}
        </Link>
        <ul className={styles.performances}>
          {performer.performances.map((performance) => (
            <li key={performance.id}>
              <Link
                href={`/performances/${performance.id}`}
                className={styles.performance}
              >
                {performance.name} · {formatDate(performance.datePerformed)}
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </li>
  );
}
