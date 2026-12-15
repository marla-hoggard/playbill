import {
  ArrowDown as ArrowDownIcon,
  ArrowUp as ArrowUpIcon,
  Trash2 as TrashIcon,
} from 'lucide-react';
import type { CastCreditErrors } from '@/actions/cast';
import Button from '@/components/ui/Button/button';
import Checkbox from '@/components/ui/Checkbox/checkbox';
import Headshot from '@/components/ui/Headshot/headshot';
import Input from '@/components/ui/Input/input';
import SelectMenu from '@/components/ui/SelectMenu/select-menu';
import Textarea from '@/components/ui/Textarea/textarea';
import type { CastRow } from './cast-row';
import styles from './cast-form.module.css';

const PERFORMED_OPTIONS = [
  { value: 'yes', label: 'Yes', performed: true },
  { value: 'no', label: 'No', performed: false },
  { value: 'unsure', label: 'Not sure', performed: null },
];

interface CastFormRowProps {
  row: CastRow;
  errors?: CastCreditErrors;
  isFirst: boolean;
  isLast: boolean;
  onChange: (changes: Partial<CastRow>) => void;
  onMove: (offset: -1 | 1) => void;
  onDelete: () => void;
}

export function CastFormRow({
  row,
  errors,
  isFirst,
  isLast,
  onChange,
  onMove,
  onDelete,
}: CastFormRowProps) {
  const fieldId = (field: string) => `${row.key}-${field}`;
  const performedOption = PERFORMED_OPTIONS.find(
    (option) => option.performed === row.performed,
  );
  const rowName = row.nameAsBilled.trim() || 'unnamed row';

  return (
    <li className={styles.row}>
      {row.headshotUrl && (
        <div className={styles.headshot}>
          <Headshot name={row.nameAsBilled} imageUrl={row.headshotUrl} alt="" />
          <Button
            type="button"
            variant="ghost"
            size="sm"
            aria-label={`Remove headshot for ${rowName}`}
            onClick={() => onChange({ headshotUrl: null })}
          >
            Remove
          </Button>
        </div>
      )}

      <div className={styles.fields}>
        <div className={styles.mainFields}>
          <Input
            id={fieldId('nameAsBilled')}
            name={fieldId('nameAsBilled')}
            label="Name as billed"
            value={row.nameAsBilled}
            onChange={(nameAsBilled) => onChange({ nameAsBilled })}
            error={errors?.nameAsBilled}
            autoComplete="off"
            required
          />
          <Input
            id={fieldId('role')}
            name={fieldId('role')}
            label="Role"
            value={row.role}
            onChange={(role) => onChange({ role })}
            error={errors?.role}
            autoComplete="off"
            required
          />
        </div>

        <div className={styles.options}>
          <Checkbox
            id={fieldId('isUnderstudy')}
            name={fieldId('isUnderstudy')}
            label="Understudy"
            checked={row.isUnderstudy}
            onChange={(isUnderstudy) => onChange({ isUnderstudy })}
          />
          <SelectMenu
            id={fieldId('performed')}
            name={fieldId('performed')}
            label="Performed?"
            value={performedOption?.value ?? 'unsure'}
            inline
            onChange={(value) =>
              onChange({
                performed:
                  PERFORMED_OPTIONS.find((option) => option.value === value)
                    ?.performed ?? null,
              })
            }
          >
            {PERFORMED_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </SelectMenu>
          {row.bio === null && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Add bio for ${rowName}`}
              onClick={() => onChange({ bio: '' })}
            >
              Add bio
            </Button>
          )}
        </div>

        {row.bio !== null && (
          <Textarea
            id={fieldId('bio')}
            name={fieldId('bio')}
            label="Bio"
            value={row.bio}
            onChange={(bio) => onChange({ bio })}
            // Saved bios are never empty, so this only focuses one the user just added
            autoFocus={row.bio === ''}
          />
        )}
      </div>

      <div className={styles.rowActions}>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Move ${rowName} up`}
          disabled={isFirst}
          onClick={() => onMove(-1)}
        >
          <ArrowUpIcon size={16} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Move ${rowName} down`}
          disabled={isLast}
          onClick={() => onMove(1)}
        >
          <ArrowDownIcon size={16} />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={`Delete ${rowName}`}
          onClick={onDelete}
        >
          <TrashIcon size={16} />
        </Button>
      </div>
    </li>
  );
}
