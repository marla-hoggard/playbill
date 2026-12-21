import { useState } from 'react';
import { Plus as PlusIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import Textarea from '@/components/ui/Textarea/textarea';
import styles from './cast-form.module.css';

interface AddNamesProps {
  value: string;
  onChange: (value: string) => void;
  onSubmit: () => void;
  /** Names that aren't in the saved cast, waiting for the user to add or skip them */
  unexpectedNames: string[];
  onAdd: (names: string[]) => void;
  onSkip: (names: string[]) => void;
}

/**
 * Adds cast members from a typed or pasted list of names, separated by new lines or commas.
 * Starts as a small button, since most casts come from photos.
 */
export function AddNames({
  value,
  onChange,
  onSubmit,
  unexpectedNames,
  onAdd,
  onSkip,
}: AddNamesProps) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <div className={styles.addNames}>
      {isOpen ? (
        <>
          <Textarea
            id="new-names"
            name="new-names"
            label="Add names (one per line, or separated by commas)"
            value={value}
            onChange={onChange}
            autoFocus
          />
          <div className={styles.options}>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                onSubmit();
                setIsOpen(false);
              }}
              disabled={!value.trim()}
            >
              Add names
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                onChange('');
                setIsOpen(false);
              }}
            >
              Cancel
            </Button>
          </div>
        </>
      ) : (
        <Button type="button" variant="ghost" size="sm" onClick={() => setIsOpen(true)}>
          <PlusIcon size={16} aria-hidden /> Add people by name
        </Button>
      )}

      {unexpectedNames.length > 0 && (
        <div className={styles.unexpected} role="status">
          <p className={styles.unexpectedMessage}>
            These names aren’t in the saved cast. Add them, or skip any that
            don’t belong or are already listed with a different spelling.
          </p>
          <ul className={styles.unexpectedList}>
            {unexpectedNames.map((name) => (
              <li key={name} className={styles.unexpectedItem}>
                <span className={styles.unexpectedName}>{name}</span>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={`Add ${name}`}
                  onClick={() => onAdd([name])}
                >
                  Add
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Skip ${name}`}
                  onClick={() => onSkip([name])}
                >
                  Skip
                </Button>
              </li>
            ))}
          </ul>
          {unexpectedNames.length > 1 && (
            <div className={styles.options}>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => onAdd(unexpectedNames)}
              >
                Add all
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => onSkip(unexpectedNames)}
              >
                Skip all
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
