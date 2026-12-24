'use client';

import { useId } from 'react';
import { Users as UsersIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import Checkbox from '@/components/ui/Checkbox/checkbox';
import styles from './person-match.module.css';

interface MatchCheckProps {
  /** How many times the user has asked for a check, or 0 before the first */
  checks: number;
  isChecking: boolean;
  /** How many names have people still to ask about, once checked */
  openCount: number;
  includeRejected: boolean;
  disabled?: boolean;
  onCheck: () => void;
  onIncludeRejectedChange: (includeRejected: boolean) => void;
}

/**
 * Checks a whole saved cast for people from other shows, which is never done on its own. People
 * the user already said "Not them" to are left out unless they ask to see them again, to catch a
 * mistaken answer.
 */
export default function MatchCheck({
  checks,
  isChecking,
  openCount,
  includeRejected,
  disabled,
  onCheck,
  onIncludeRejectedChange,
}: MatchCheckProps) {
  const id = useId();
  return (
    <div className={styles.matchCheck}>
      <div className={styles.matchCheckControls}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          loading={checks > 0 && isChecking}
          onClick={onCheck}
        >
          <UsersIcon size={16} aria-hidden /> Check for people from other shows
        </Button>
        <Checkbox
          id={`${id}-include-rejected`}
          name="include-rejected"
          label="Include people marked “Not them”"
          checked={includeRejected}
          onChange={onIncludeRejectedChange}
        />
      </div>
      {checks > 0 && !isChecking && (
        <p className={styles.hint} role="status">
          {openCount === 0
            ? 'No one here looks like someone from another show.'
            : `${openCount} ${
                openCount === 1 ? 'name' : 'names'
              } may be people from other shows. Look for “Seen before?” under each.`}
        </p>
      )}
    </div>
  );
}
