import Button from '@/components/ui/Button/button';
import type { SimilarMembers } from './cast-list-import';
import styles from './cast-form.module.css';

interface SimilarNamesProps {
  similar: SimilarMembers[];
  onCombine: (similar: SimilarMembers, nameAsBilled: string) => void;
  onKeepBoth: (similar: SimilarMembers) => void;
}

/**
 * Asks about new names that are almost the same as someone else's. Either spelling could be the
 * misread one, so nothing changes until the user picks.
 */
export function SimilarNames({ similar, onCombine, onKeepBoth }: SimilarNamesProps) {
  if (!similar.length) return null;

  return (
    <div className={styles.unexpected}>
      <p className={styles.unexpectedMessage}>
        These names are almost the same. If they’re one person, choose the spelling in the playbill.
      </p>
      <ul className={styles.unexpectedList}>
        {similar.map((pair) => {
          const { key, original, added } = pair;
          return (
            <li key={key} className={styles.similarItem}>
              {[
                { row: original, source: original.id ? 'Already in the cast' : 'Listed first' },
                { row: added, source: 'New' },
              ].map(({ row, source }) => (
                <Button
                  key={row.key}
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={`Use ${row.nameAsBilled} (${source})`}
                  onClick={() => onCombine(pair, row.nameAsBilled)}
                >
                  <span className={styles.similarChoice}>
                    <span>Use “{row.nameAsBilled}”</span>
                    <span className={styles.similarSource}>{source}</span>
                  </span>
                </Button>
              ))}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label={`${original.nameAsBilled} and ${added.nameAsBilled} are different people`}
                onClick={() => onKeepBoth(pair)}
              >
                Different people
              </Button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
