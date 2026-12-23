import Link from 'next/link';
import type { Performer, PerformerPerformance } from '@/types/people';
import Headshot from '@/components/ui/Headshot/headshot';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import { CreditBadges } from '@/components/performances/credit-badges/credit-badges';
import { formatDate, formatLocation, formatRole } from '@/lib/format';
import styles from './performer-view.module.css';
import { BioText } from '@/components/performances/bio-text/bio-text';

interface PerformerViewProps {
  performer: Performer;
}

export function PerformerView({ performer }: PerformerViewProps) {
  return (
    <article className={styles.performer}>
      <header className={styles.header}>
        <Headshot
          name={performer.canonicalName}
          imageUrl={performer.headshotUrl}
          alt=""
          size="lg"
        />
        <h1 className={styles.name}>{performer.canonicalName}</h1>
      </header>
      <section className={styles.performances}>
        <h2 className={styles.heading}>Performances</h2>
        <ul className={styles.list}>
          {performer.performances.map((performance) => (
            <PerformanceItem key={performance.id} performance={performance} />
          ))}
        </ul>
      </section>
    </article>
  );
}

function PerformanceItem({
  performance,
}: {
  performance: PerformerPerformance;
}) {
  return (
    <li className={styles.item}>
      <Headshot
        name={performance.nameAsBilled}
        imageUrl={performance.headshotUrl}
        alt=""
      />
      <div className={styles.content}>
        <div className={styles.details}>
          <h3 className={styles.title}>
            <Link href={`/performances/${performance.id}`}>
              {performance.name}
            </Link>
          </h3>
          <span className={styles.meta}>
            {formatDate(performance.datePerformed)} ·{' '}
            {formatLocation(performance)}
          </span>
          <span className={styles.meta}>
            Billed as {performance.nameAsBilled}
          </span>
        </div>
        {performance.roles.length > 0 && (
          <ul className={styles.roles}>
            {performance.roles.map((role) => (
              <li key={role.id} className={styles.role}>
                <span className={styles.roleName}>{formatRole(role)}</span>
                <CreditBadges credit={role} />
              </li>
            ))}
          </ul>
        )}
        {performance.bio && (
          <Disclosure label="Bio" open>
            <BioText text={performance.bio} className={styles.bio} />
          </Disclosure>
        )}
      </div>
    </li>
  );
}
