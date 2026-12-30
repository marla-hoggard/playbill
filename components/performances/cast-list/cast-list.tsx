import Link from 'next/link';
import IfSignedIn from '@/components/auth/if-signed-in';
import type {
  PerformanceCastCredit,
  PerformanceCastMember,
} from '@/types/performance';
import Headshot from '@/components/ui/Headshot/headshot';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import { CreditBadges } from '@/components/performances/credit-badges/credit-badges';
import { formatRole } from '@/lib/format';
import ToggleBios from './toggle-bios';
import styles from './cast-list.module.css';
import { BioText } from '@/components/performances/bio-text/bio-text';

interface CastListProps {
  performanceId: string;
  castMembers: PerformanceCastMember[];
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

export function CastList({
  performanceId,
  castMembers,
  castList,
}: CastListProps) {
  const hasCast = castMembers.length > 0;
  const memberIdsWithRoles = new Set(castList.map((c) => c.castMemberId));
  const membersWithoutRoles = castMembers.filter(
    ({ id }) => !memberIdsWithRoles.has(id),
  );

  return (
    <section className={styles.cast}>
      <header className={styles.headingRow}>
        <h2 className={styles.heading}>Cast</h2>
        <div className={styles.actions}>
          {castMembers.some(({ bio }) => bio) && <ToggleBios />}
          <IfSignedIn>
            <Link
              href={`/performances/${performanceId}/cast/edit`}
              className={styles.editLink}
            >
              {hasCast ? 'Edit cast' : 'Add cast'}
            </Link>
          </IfSignedIn>
        </div>
      </header>
      {hasCast ? (
        <ul className={styles.list}>
          {castList.map((credit) => (
            <CastListItem key={credit.id} member={credit} credit={credit} />
          ))}
          {membersWithoutRoles.map((member) => (
            <CastListItem key={member.id} member={member} />
          ))}
        </ul>
      ) : (
        <p className={styles.empty}>No cast has been added yet.</p>
      )}
    </section>
  );
}

interface CastListItemProps {
  member: Omit<PerformanceCastMember, 'id'>;
  /** Omitted for someone whose roles haven't been added yet */
  credit?: PerformanceCastCredit;
}

function CastListItem({ member, credit }: CastListItemProps) {
  return (
    <li className={styles.item}>
      <Headshot
        name={member.nameAsBilled}
        imageUrl={member.headshotUrl}
        alt=""
      />
      <div className={styles.content}>
        <div className={styles.topLine}>
          <div className={styles.credit}>
            <Link
              href={`/performers/${member.personId}`}
              className={styles.name}
            >
              {member.nameAsBilled}
            </Link>
            {credit && (
              <span className={styles.role}>{formatRole(credit)}</span>
            )}
          </div>
          {credit && <CreditBadges credit={credit} />}
        </div>
        {member.bio && (
          <Disclosure label="Bio">
            <BioText text={member.bio} className={styles.bio} />
          </Disclosure>
        )}
      </div>
    </li>
  );
}
