import Image from 'next/image';
import Link from 'next/link';
import type { CompletePerformance } from '@/types/performance';
import { CastList } from '@/components/performances/cast-list/cast-list';
import styles from './performance-view.module.css';

function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatTime(time: string): string {
  const [hour, minute] = time.split(':').map(Number);
  const period = hour >= 12 ? 'PM' : 'AM';
  const displayHour = hour % 12 === 0 ? 12 : hour % 12;
  return `${displayHour}:${String(minute).padStart(2, '0')} ${period}`;
}

interface PerformanceViewProps {
  performance: CompletePerformance;
}

export function PerformanceView({ performance }: PerformanceViewProps) {
  const { seenBy, castList } = performance;

  return (
    <article className={styles.card}>
      {performance.imageUrl && (
        <Image
          className={styles.image}
          src={performance.imageUrl}
          alt={performance.name}
          width={640}
          height={360}
          loading="eager"
        />
      )}
      <header className={styles.titleRow}>
        <h1 className={styles.title}>{performance.name}</h1>
        <Link
          href={`/performances/${performance.id}/edit`}
          className={styles.editLink}
        >
          Edit
        </Link>
      </header>
      <dl className={styles.details}>
        <div className={styles.detail}>
          <dt>Venue</dt>
          <dd>{performance.venue ?? '—'}</dd>
        </div>
        <div className={styles.detail}>
          <dt>City</dt>
          <dd>{performance.city}</dd>
        </div>
        {performance.state !== 'NA' && (
          <div className={styles.detail}>
            <dt>State</dt>
            <dd>{performance.state}</dd>
          </div>
        )}
        {performance.country !== 'USA' && (
          <div className={styles.detail}>
            <dt>Country</dt>
            <dd>{performance.country}</dd>
          </div>
        )}
        <div className={styles.detail}>
          <dt>Level</dt>
          <dd>{performance.level}</dd>
        </div>
        <div className={styles.detail}>
          <dt>Date</dt>
          <dd>{formatDate(performance.datePerformed)}</dd>
        </div>
        {performance.timePerformed && (
          <div className={styles.detail}>
            <dt>Time</dt>
            <dd>{formatTime(performance.timePerformed)}</dd>
          </div>
        )}
      </dl>
      <CastList performanceId={performance.id} castList={castList} />
      <section className={styles.seenBy}>
        <h2>Seen by</h2>
        {seenBy.length === 0 ? (
          <p className={styles.seenByEmpty}>
            No one has seen this performance yet.
          </p>
        ) : (
          <ul className={styles.seenByList}>
            {seenBy.map((entry) => (
              <li key={entry.userId} className={styles.seenByItem}>
                <div className={styles.seenByContent}>
                  <div className={styles.seenByLine}>
                    <span className={styles.seenByName}>
                      {entry.firstName} {entry.lastName}
                    </span>
                    {entry.rating && (
                      <span className={styles.seenByRating}>
                        Rating: {entry.rating}
                      </span>
                    )}
                  </div>
                  {entry.review && (
                    <p className={styles.seenByReview}>{entry.review}</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </article>
  );
}
