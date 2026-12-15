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
      {/* `performed` is null when unknown, so only an explicit false means they were out.
          Performing is the norm, so it's only shown out for those that did not perform. */}
      {credit.isUnderstudy && credit.performed === true && (
        <Badge variant="success">Performed</Badge>
      )}
      {credit.performed === false && (
        <Badge variant="warning">Did not perform</Badge>
      )}
    </div>
  );
}
