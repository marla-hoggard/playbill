import type { ReactNode } from 'react';
import { Trash2 as TrashIcon } from 'lucide-react';
import type { CastMemberErrors } from '@/actions/cast';
import Badge from '@/components/ui/Badge/badge';
import Button from '@/components/ui/Button/button';
import Headshot from '@/components/ui/Headshot/headshot';
import Input from '@/components/ui/Input/input';
import Textarea from '@/components/ui/Textarea/textarea';
import type { MemberRow as MemberRowState } from './cast-rows';
import { HeadshotUpload } from './headshot-upload';
import styles from './cast-form.module.css';

interface MemberRowProps {
  row: MemberRowState;
  performanceName: string;
  /** While the cast is being saved */
  disabled: boolean;
  errors?: CastMemberErrors;
  hasRole: boolean;
  /** Not saved yet, when others in the cast are */
  isNew: boolean;
  onChange: (changes: Partial<MemberRowState>) => void;
  onDelete: () => void;
  /** Runs a headshot upload, which the form waits for before it can be saved */
  trackUpload: (upload: () => Promise<void>) => Promise<void>;
  /** Shown under the name, such as people from other shows this may be */
  children?: ReactNode;
}

export function MemberRow({
  row,
  performanceName,
  disabled,
  errors,
  hasRole,
  isNew,
  onChange,
  onDelete,
  trackUpload,
  children,
}: MemberRowProps) {
  const fieldId = (field: string) => `${row.key}-${field}`;
  const rowName = row.nameAsBilled.trim() || 'unnamed cast member';

  return (
    <li className={styles.row}>
      <div className={styles.headshot}>
        <Headshot name={row.nameAsBilled} imageUrl={row.headshotUrl} alt="" />
        {row.headshotUrl && (
          <Button
            variant="ghost"
            size="sm"
            aria-label={`Remove headshot for ${rowName}`}
            onClick={() => onChange({ headshotUrl: null })}
          >
            Remove
          </Button>
        )}
      </div>

      <div className={styles.fields}>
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
        <div className={styles.options}>
          {isNew && <Badge variant="warning">New</Badge>}
          {!hasRole && <Badge variant="warning">No role yet</Badge>}
          <HeadshotUpload
            name={rowName}
            performanceName={performanceName}
            hasHeadshot={row.headshotUrl !== null}
            disabled={disabled}
            trackUpload={trackUpload}
            onUpload={(headshotUrl) => onChange({ headshotUrl })}
          />
          {row.bio === null && (
            <Button
              variant="ghost"
              size="sm"
              aria-label={`Add bio for ${rowName}`}
              onClick={() => onChange({ bio: '' })}
            >
              Add bio
            </Button>
          )}
        </div>
        {children}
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
          variant="ghost"
          size="sm"
          aria-label={
            hasRole ? `Delete ${rowName} and their roles` : `Delete ${rowName}`
          }
          onClick={onDelete}
        >
          <TrashIcon size={16} />
        </Button>
      </div>
    </li>
  );
}
