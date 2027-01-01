import type { DbCastCredit } from '@/types/cast';
import Badge from '@/components/ui/Badge/badge';
import styles from './credit-badges.module.css';

interface CreditBadgesProps {
  credit: Pick<DbCastCredit, 'isUnderstudy' | 'performed'>;
}

export function CreditBadges({ credit }: CreditBadgesProps) {
  return (
    <div className={styles.badges}>
      {credit.isUnderstudy && <Badge>Understudy</Badge>}
      {/* Performing is the norm, so it's only pointed out for understudies. Otherwise a badge
          means they were out, or that it's unknown, which is a null `performed`. */}
      {credit.isUnderstudy && credit.performed === true && (
        <Badge variant="success">Performed</Badge>
      )}
      {credit.performed === false && (
        <Badge variant="warning">Did not perform</Badge>
      )}
      {credit.performed === null && <Badge>Unsure if performed</Badge>}
    </div>
  );
}
