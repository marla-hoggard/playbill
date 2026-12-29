import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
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

/** The menu option that opens the field for a new person's name. Never a member's key. */
const ADD_NEW = 'add-new-member';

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
  /** Gives the role to someone with this name, adding them to the cast if they aren't in it */
  onAddMember: (name: string) => void;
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
  onAddMember,
  onAddBelow,
  onMove,
  onDelete,
}: RoleRowProps) {
  const fields = useRef<HTMLDivElement>(null);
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

  /** Goes back to the menu, focusing it since the button or field just used is gone */
  const closeNewMember = (update: () => void) => {
    flushSync(update);
    fields.current?.querySelector('select')?.focus();
  };

  return (
    <li className={styles.row}>
      <div className={styles.fields}>
        <div ref={fields} className={styles.mainFields}>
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
          {row.newMemberName === undefined ? (
            <SelectMenu
              id={fieldId('member')}
              name={fieldId('member')}
              label="Cast member"
              value={row.memberKey}
              onChange={(value) =>
                onChange(
                  value === ADD_NEW
                    ? { newMemberName: '' }
                    : { memberKey: value },
                )
              }
              // Once someone is chosen, any problem with their name is shown on the member instead
              error={row.memberKey ? null : errors?.nameAsBilled}
              required
            >
              {/* Only a placeholder. Disabled too, since Safari still lists hidden options. */}
              <option value="" disabled hidden>
                Choose…
              </option>
              <option value={ADD_NEW}>Add someone new…</option>
              {options.map((member) => (
                <option key={member.key} value={member.key}>
                  {member.nameAsBilled.trim() || 'Unnamed'}
                </option>
              ))}
            </SelectMenu>
          ) : (
            <NewMemberField
              id={fieldId('newMember')}
              value={row.newMemberName}
              onChange={(newMemberName) => onChange({ newMemberName })}
              onAdd={(name) => closeNewMember(() => onAddMember(name))}
              onCancel={() =>
                closeNewMember(() => onChange({ newMemberName: undefined }))
              }
            />
          )}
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
          {isNewMember && <Badge variant="warning">New person</Badge>}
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

interface NewMemberFieldProps {
  id: string;
  value: string;
  onChange: (name: string) => void;
  onAdd: (name: string) => void;
  onCancel: () => void;
}

/** Replaces a role's cast member menu while typing the name of someone who isn't in the cast */
function NewMemberField({
  id,
  value,
  onChange,
  onAdd,
  onCancel,
}: NewMemberFieldProps) {
  const container = useRef<HTMLDivElement>(null);
  // It only appears when the user asks for it, so they're ready to type
  useEffect(() => container.current?.querySelector('input')?.focus(), []);

  return (
    <div
      ref={container}
      className={styles.newMember}
      onKeyDown={(event) => {
        if (event.key === 'Escape') onCancel();
        // Enter in the field would otherwise save the whole cast
        if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault();
          if (value.trim()) onAdd(value);
        }
      }}
    >
      <Input
        id={id}
        name={id}
        label="New cast member"
        value={value}
        onChange={onChange}
        autoComplete="off"
      />
      <div className={styles.newMemberActions}>
        <Button
          type="button"
          size="sm"
          disabled={!value.trim()}
          onClick={() => onAdd(value)}
        >
          Add
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </div>
  );
}
