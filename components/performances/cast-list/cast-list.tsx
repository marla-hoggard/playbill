import Link from 'next/link';
import type { PerformanceCastCredit } from '@/types/performance';
import Headshot from '@/components/ui/Headshot/headshot';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import { CreditBadges } from '@/components/performances/credit-badges/credit-badges';
import { formatRole } from '@/lib/format';
import styles from './cast-list.module.css';

interface CastListProps {
  performanceId: string;
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

export function CastList({ performanceId, castList }: CastListProps) {
  const hasCast = castList.length > 0;

  return (
    <section className={styles.cast}>
      <header className={styles.headingRow}>
        <h2 className={styles.heading}>Cast</h2>
        <Link
          href={`/performances/${performanceId}/cast/edit`}
          className={styles.editLink}
        >
          {hasCast ? 'Edit cast' : 'Add cast'}
        </Link>
      </header>
      {hasCast ? (
        <ul className={styles.list}>
          {castList.map((credit) => (
            <CastListItem key={credit.id} credit={credit} />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No cast has been added yet.</p>
      )}
    </section>
  );
}

function CastListItem({ credit }: { credit: PerformanceCastCredit }) {
  return (
    <li className={styles.item}>
      <Headshot
        name={credit.nameAsBilled}
        imageUrl={credit.headshotUrl}
        alt=""
      />
      <div className={styles.content}>
        <div className={styles.topLine}>
          <div className={styles.credit}>
            <Link
              href={`/performers/${credit.personId}`}
              className={styles.name}
            >
              {credit.nameAsBilled}
            </Link>
            <span className={styles.role}>{formatRole(credit)}</span>
          </div>
          <CreditBadges credit={credit} />
        </div>
        {credit.bio && (
          <Disclosure label="Bio">
            <p className={styles.bio}>{credit.bio}</p>
          </Disclosure>
        )}
      </div>
    </li>
  );
}
