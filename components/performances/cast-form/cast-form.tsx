'use client';

import { useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  type CastMemberErrors,
  type CastRoleErrors,
  saveCast,
} from '@/actions/cast';
import Button from '@/components/ui/Button/button';
import { useToast } from '@/components/ui/Toast/toast';
import { confirmLeaving, useWarnBeforeLeaving } from '@/components/layout/unsaved-changes';
import EditTitle from '@/components/performances/edit-title/edit-title';
import { findByName, parseNames } from '@/lib/match-names';
import type {
  PerformanceCastCredit,
  PerformanceCastMember,
} from '@/types/performance';
import { AddNames } from './add-names';
import {
  createMemberRow,
  createRoleRow,
  isUnusedRole,
  type MemberRow as MemberRowState,
  memberFromRow,
  roleFromRow,
  type RoleRow as RoleRowState,
  rowFromCredit,
  rowFromMember,
} from './cast-rows';
import { MemberRow } from './member-row';
import { RoleRow } from './role-row';
import styles from './cast-form.module.css';

interface CastFormProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

export function CastForm({
  performanceId,
  performanceName,
  castMembers,
  castList,
}: CastFormProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [members, setMembers] = useState(() => castMembers.map(rowFromMember));
  const [roles, setRoles] = useState(() => castList.map(rowFromCredit));
  const [newNames, setNewNames] = useState('');
  const [unexpectedNames, setUnexpectedNames] = useState<string[]>([]);
  const [memberErrors, setMemberErrors] = useState<
    Record<string, CastMemberErrors>
  >({});
  const [roleErrors, setRoleErrors] = useState<Record<string, CastRoleErrors>>(
    {},
  );
  const addedRowCount = useRef(0);

  // Next keeps this form's state when the user navigates away, so start over
  // from the saved cast whenever the server sends it again
  const [prevCastList, setPrevCastList] = useState(castList);
  if (castList !== prevCastList) {
    setPrevCastList(castList);
    setMembers(castMembers.map(rowFromMember));
    setRoles(castList.map(rowFromCredit));
    setNewNames('');
    setUnexpectedNames([]);
    setMemberErrors({});
    setRoleErrors({});
  }

  // Compared by value, so changes that are undone don't count
  const hasUnsavedChanges =
    newNames.trim() !== '' ||
    JSON.stringify(members) !== JSON.stringify(castMembers.map(rowFromMember)) ||
    JSON.stringify(roles) !== JSON.stringify(castList.map(rowFromCredit));
  useWarnBeforeLeaving(hasUnsavedChanges);

  const createKey = () => {
    addedRowCount.current += 1;
    return `added-${addedRowCount.current}`;
  };

  const addMembers = (names: string[]) => {
    const rows = names.map((name) => createMemberRow(createKey(), name));
    setMembers((prev) => [...prev, ...rows]);
  };

  const handleAddNames = () => {
    const names = parseNames(newNames);
    const missingNames = names.filter((name) => !findByName(name, members));

    // Once a cast has been saved, a new name is more likely to be a mistake
    if (castMembers.length > 0) setUnexpectedNames(missingNames);
    else addMembers(missingNames);
    setNewNames('');

    const matchCount = names.length - missingNames.length;
    if (matchCount > 0) {
      toast({
        title: `${matchCount} of ${names.length} ${names.length === 1 ? 'name is' : 'names are'} already in the cast`,
        type: 'info',
      });
    }
  };

  const skipUnexpectedNames = (names: string[]) => {
    setUnexpectedNames((prev) => prev.filter((name) => !names.includes(name)));
  };

  const updateMember = (key: string, changes: Partial<MemberRowState>) => {
    setMembers((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  };

  const deleteMember = (key: string) => {
    setMembers((prev) => prev.filter((row) => row.key !== key));
    setRoles((prev) => prev.filter((row) => row.memberKey !== key));
  };

  const updateRole = (key: string, changes: Partial<RoleRowState>) => {
    setRoles((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  };

  const moveRole = (index: number, offset: -1 | 1) => {
    setRoles((prev) => {
      const next = [...prev];
      const [row] = next.splice(index, 1);
      next.splice(index + offset, 0, row);
      return next;
    });
  };

  const deleteRole = (key: string) => {
    setRoles((prev) => prev.filter((row) => row.key !== key));
  };

  const addRoles = (memberKeys: string[]) => {
    const rows = memberKeys.map((key) => createRoleRow(createKey(), key));
    setRoles((prev) => [...prev, ...rows]);
  };

  const memberKeysWithRoles = new Set(roles.map((row) => row.memberKey));
  const membersWithoutRoles = members.filter(
    ({ key }) => !memberKeysWithRoles.has(key),
  );

  // Uses onSubmit rather than a form action because React resets the form after
  // an action, which visually resets controlled checkboxes and selects on a failed save
  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Saving leaves the page, which would silently drop these names
    if (newNames.trim() || unexpectedNames.length > 0) {
      toast({
        title: 'Some names haven’t been added',
        description: 'Add or clear the new names, then save again.',
        type: 'error',
      });
      return;
    }
    const submittedRoles = roles.filter((row) => !isUnusedRole(row));

    startTransition(async () => {
      const failure = await saveCast({
        performanceId,
        members: members.map(memberFromRow),
        roles: submittedRoles.map((row) => roleFromRow(row, members)),
      });
      setMemberErrors(
        Object.fromEntries(
          failure.memberErrors.map((errors, i) => [members[i].key, errors]),
        ),
      );
      setRoleErrors(
        Object.fromEntries(
          failure.roleErrors.map((errors, i) => [
            submittedRoles[i].key,
            errors,
          ]),
        ),
      );
      toast({
        title: 'Could not save cast',
        description: failure.message,
        type: 'error',
      });
    });
  };

  return (
    <form onSubmit={handleSubmit} className={styles.form} noValidate>
      <header>
        <EditTitle
          title="Edit Cast"
          performanceId={performanceId}
          performanceName={performanceName}
        />
        <Link
          href={`/performances/${performanceId}/cast/headshots`}
          className={styles.headerLink}
          onNavigate={confirmLeaving}
        >
          Import or adjust headshots
        </Link>
      </header>

      <section className={styles.section}>
        <h2 className={styles.heading}>Cast members</h2>
        {members.length > 0 && (
          <ul className={styles.rows}>
            {members.map((row) => (
              <MemberRow
                key={row.key}
                row={row}
                errors={memberErrors[row.key]}
                hasRole={memberKeysWithRoles.has(row.key)}
                onChange={(changes) => updateMember(row.key, changes)}
                onDelete={() => deleteMember(row.key)}
              />
            ))}
          </ul>
        )}
        <AddNames
          value={newNames}
          onChange={setNewNames}
          onSubmit={handleAddNames}
          unexpectedNames={unexpectedNames}
          onAdd={(names) => {
            addMembers(names);
            skipUnexpectedNames(names);
          }}
          onSkip={skipUnexpectedNames}
        />
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Roles, in billing order</h2>
        {members.length === 0 ? (
          <p className={styles.empty}>Add cast members to give them roles.</p>
        ) : (
          <>
            <ol className={styles.rows}>
              {roles.map((row, index) => (
                <RoleRow
                  key={row.key}
                  row={row}
                  members={members}
                  errors={roleErrors[row.key]}
                  isFirst={index === 0}
                  isLast={index === roles.length - 1}
                  onChange={(changes) => updateRole(row.key, changes)}
                  onMove={(offset) => moveRole(index, offset)}
                  onDelete={() => deleteRole(row.key)}
                />
              ))}
            </ol>
            <div className={styles.addRoles}>
              <Button
                type="button"
                variant="secondary"
                onClick={() => addRoles([''])}
              >
                Add role
              </Button>
              {membersWithoutRoles.length > 0 && (
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() =>
                    addRoles(membersWithoutRoles.map(({ key }) => key))
                  }
                >
                  {`Add a role for everyone without one (${membersWithoutRoles.length})`}
                </Button>
              )}
            </div>
          </>
        )}
      </section>

      <div className={styles.formActions}>
        <Button
          type="button"
          variant="secondary"
          onClick={() => router.push(`/performances/${performanceId}`)}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button type="submit" disabled={isPending}>
          {isPending ? 'Saving...' : 'Save cast'}
        </Button>
      </div>
    </form>
  );
}
