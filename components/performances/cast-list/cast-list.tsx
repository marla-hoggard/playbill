import type { PerformanceCastCredit } from '@/types/performance';
import Headshot from '@/components/ui/Headshot/headshot';
import Badge from '@/components/ui/Badge/badge';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import styles from './cast-list.module.css';

interface CastListProps {
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

export function CastList({ castList }: CastListProps) {
  return (
    <section className={styles.cast}>
      <h2 className={styles.heading}>Cast</h2>
      {castList.length === 0 ? (
        <p className={styles.empty}>No cast has been added yet.</p>
      ) : (
        <ul className={styles.list}>
          {castList.map((credit) => (
            <CastListItem key={credit.id} credit={credit} />
          ))}
        </ul>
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
            <span className={styles.name}>{credit.nameAsBilled}</span>
            <span className={styles.role}>
              {credit.isUnderstudy && credit.performed && 'u/s '}
              {credit.role}
            </span>
          </div>
          <div className={styles.badges}>
            {credit.isUnderstudy && <Badge>Understudy</Badge>}
            {/* `performed` is null when unknown, so only an explicit false means they were out.
                Performing is the norm, so it's only called out for those that did not perform. */}
            {credit.isUnderstudy && credit.performed === true && (
              <Badge variant="success">Performed</Badge>
            )}
            {credit.performed === false && (
              <Badge variant="warning">Did not perform</Badge>
            )}
          </div>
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
