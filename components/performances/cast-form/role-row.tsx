import { clsx } from 'clsx';
import {
  ArrowDown as ArrowDownIcon,
  ArrowUp as ArrowUpIcon,
  Plus as PlusIcon,
  Trash2 as TrashIcon,
} from 'lucide-react';
import type { CastRoleErrors } from '@/actions/cast';
import Badge from '@/components/ui/Badge/badge';
import Button from '@/components/ui/Button/button';
import Checkbox from '@/components/ui/Checkbox/checkbox';
import Input from '@/components/ui/Input/input';
import SelectMenu from '@/components/ui/SelectMenu/select-menu';
import type { MemberRow, RoleRow as RoleRowState } from './cast-rows';
import styles from './cast-form.module.css';

const PERFORMED_OPTIONS = [
  { value: 'yes', label: 'Yes', performed: true },
  { value: 'no', label: 'No', performed: false },
  { value: 'unsure', label: 'Not sure', performed: null },
];

interface RoleRowProps {
  row: RoleRowState;
  /** In the order to list them in the menu */
  members: MemberRow[];
  errors?: CastRoleErrors;
  /** The person isn't saved yet, when others in the cast are */
  isNewMember: boolean;
  isFirst: boolean;
  isLast: boolean;
  onChange: (changes: Partial<RoleRowState>) => void;
  /** Adds an empty role right after this one */
  onAddBelow: () => void;
  onMove: (offset: -1 | 1) => void;
  onDelete: () => void;
}

export function RoleRow({
  row,
  members,
  errors,
  isNewMember,
  isFirst,
  isLast,
  onChange,
  onAddBelow,
  onMove,
  onDelete,
}: RoleRowProps) {
  const fieldId = (field: string) => `${row.key}-${field}`;
  const performedOption = PERFORMED_OPTIONS.find(
    (option) => option.performed === row.performed,
  );
  const rowName = row.role.trim() || 'unnamed role';
  // A name is blank while the user is retyping it. That person can't be chosen, but stays in the
  // menu of a role they already have, which would otherwise look like nobody was chosen.
  const options = members.filter(
    ({ key, nameAsBilled }) => nameAsBilled.trim() || key === row.memberKey,
  );

  return (
    <li className={styles.row}>
      <div className={styles.fields}>
        <div className={styles.mainFields}>
          {/* Role first, as playbills print it, to check against the page */}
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
          <SelectMenu
            id={fieldId('member')}
            name={fieldId('member')}
            label="Cast member"
            value={row.memberKey}
            onChange={(memberKey) => onChange({ memberKey })}
            // Once someone is chosen, any problem with their name is shown on the member instead
            error={row.memberKey ? null : errors?.nameAsBilled}
            required
          >
            <option value="">Choose…</option>
            {options.map((member) => (
              <option key={member.key} value={member.key}>
                {member.nameAsBilled.trim() || 'Unnamed'}
              </option>
            ))}
          </SelectMenu>
        </div>

        <div className={styles.options}>
          {isNewMember && <Badge variant="warning">New person</Badge>}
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
        </div>
      </div>

      <div className={clsx(styles.rowActions, styles.roleActions)}>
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
          aria-label={`Add a role below ${rowName}`}
          title="Add a role below"
          onClick={onAddBelow}
        >
          <PlusIcon size={16} />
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
