'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import { flushSync } from 'react-dom';
import { useRouter } from 'next/navigation';
import {
  type CastMemberErrors,
  type CastRoleErrors,
  saveCast,
} from '@/actions/cast';
import Button from '@/components/ui/Button/button';
import ButtonLink from '@/components/ui/Button/button-link';
import { useToast } from '@/components/ui/Toast/toast';
import {
  confirmLeaving,
  useWarnBeforeLeaving,
} from '@/components/layout/unsaved-changes';
import EditTitle from '@/components/performances/edit-title/edit-title';
import {
  getDecision,
  getLinkedElsewhere,
  getOpenMatches,
  hasAnswers,
  linkPerson,
  type MatchDecisions,
  rejectPerson,
  renameDecision,
  toPersonFields,
  unlinkPerson,
  unrejectPerson,
} from '@/components/performances/person-match/match-decisions';
import MatchCheck from '@/components/performances/person-match/match-check';
import PersonMatchSuggestion from '@/components/performances/person-match/person-match';
import { usePossibleMatches } from '@/components/performances/person-match/use-possible-matches';
import Headshot from '@/components/ui/Headshot/headshot';
import { findByName, getNameKey, parseNames } from '@/lib/match-names';
import type { FoundRole } from '@/types/ai';
import type {
  PerformanceCastCredit,
  PerformanceCastMember,
} from '@/types/performance';
import { AddNames } from './add-names';
import {
  addMemberForRole,
  type Cast,
  combineMembers,
  findSimilarMembers,
  importCastList,
  type ImportMode,
} from './cast-list-import';
import { CastListPhoto } from './cast-list-photo';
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
  sortMembersByName,
} from './cast-rows';
import { MemberRow } from './member-row';
import { RoleRow } from './role-row';
import { SimilarNames } from './similar-names';
import styles from './cast-form.module.css';

interface CastFormProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
  /** Credits in billing order */
  castList: PerformanceCastCredit[];
}

function getSavedCast(
  castMembers: PerformanceCastMember[],
  castList: PerformanceCastCredit[],
): Cast {
  return {
    members: castMembers.map(rowFromMember),
    roles: castList.map(rowFromCredit),
  };
}

/** Scrolls to a section's heading, and focuses it so that a screen reader moves there too */
function jumpTo(heading: HTMLElement | null) {
  heading?.scrollIntoView({ behavior: 'smooth' });
  heading?.focus({ preventScroll: true });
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
  // Together, because reading a cast list changes both from whatever they are by then
  const [cast, setCast] = useState(() => getSavedCast(castMembers, castList));
  const { members, roles } = cast;
  const [isReading, setIsReading] = useState(false);
  /** Headshots being uploaded. Saving waits for them, since it starts the form over without them. */
  const [uploadCount, setUploadCount] = useState(0);
  // Pairs of similar names that the user said are different people
  const [differentPeople, setDifferentPeople] = useState<string[]>([]);
  /** What the user said about people from other shows each member may be, saved with them */
  const [decisions, setDecisions] = useState<MatchDecisions>({});
  /**
   * How many times the user asked to check every saved member for people from other shows. Until
   * they do, a saved member is only checked once renamed, since they were likely checked before.
   */
  const [savedChecks, setSavedChecks] = useState(0);
  /** Whether those checks show people already marked "Not them" again, to catch a mistake */
  const [includeRejected, setIncludeRejected] = useState(false);
  const [newNames, setNewNames] = useState('');
  const [unexpectedNames, setUnexpectedNames] = useState<string[]>([]);
  const [memberErrors, setMemberErrors] = useState<
    Record<string, CastMemberErrors>
  >({});
  const [roleErrors, setRoleErrors] = useState<Record<string, CastRoleErrors>>(
    {},
  );
  const addedRowCount = useRef(0);
  const form = useRef<HTMLFormElement>(null);
  const title = useRef<HTMLElement>(null);
  const membersHeading = useRef<HTMLHeadingElement>(null);
  const rolesHeading = useRef<HTMLHeadingElement>(null);

  // For links from other pages. The browser looks for the section before the cast has loaded.
  useEffect(() => {
    if (window.location.hash === '#roles')
      rolesHeading.current?.scrollIntoView();
  }, []);

  // Next keeps this form's state when the user navigates away, so start over
  // from the saved cast whenever the server sends it again
  const [prevCastList, setPrevCastList] = useState(castList);
  // Keys the parts of the form with state of their own, so they start over too
  const [formVersion, setFormVersion] = useState(0);
  if (castList !== prevCastList) {
    setPrevCastList(castList);
    setFormVersion(formVersion + 1);
    setCast(getSavedCast(castMembers, castList));
    setIsReading(false);
    setDifferentPeople([]);
    setDecisions({});
    setSavedChecks(0);
    setNewNames('');
    setUnexpectedNames([]);
    setMemberErrors({});
    setRoleErrors({});
  }

  const savedById = new Map(castMembers.map((member) => [member.id, member]));
  const personIdOf = (row: MemberRowState) =>
    row.id ? savedById.get(row.id)?.personId : undefined;
  /**
   * New members are always checked for people from other shows. A saved member is only checked
   * once renamed, or when the user asks to check everyone, since they already have their person.
   */
  const isChecked = (row: MemberRowState) => {
    const saved = row.id ? savedById.get(row.id) : undefined;
    return (
      !saved ||
      savedChecks > 0 ||
      getNameKey(saved.nameAsBilled) !== getNameKey(row.nameAsBilled)
    );
  };
  const checkedRows = members.filter(isChecked);
  const checkedNames = checkedRows.map(({ nameAsBilled }) => nameAsBilled);
  const { getMatches, isChecking } = usePossibleMatches(
    performanceId,
    checkedRows.map((row) => ({
      name: row.nameAsBilled,
      personId: personIdOf(row),
    })),
    {
      // Saving changes who's in which show, so everything is looked up again afterwards
      version: `${formVersion}.${savedChecks}`,
      // Only for a check the user asked for, not a rename or a new name
      includeRejected: savedChecks > 0 && includeRejected,
    },
  );
  // Nobody already in this cast is offered, since one person can only be in it once
  const peopleInCast = castMembers.map(({ personId }) => personId);
  const getMatchProps = (row: MemberRowState) => ({
    matches: getMatches(row.nameAsBilled, personIdOf(row)),
    decision: getDecision(decisions, row.nameAsBilled),
    linkedElsewhere: new Set([
      ...getLinkedElsewhere(decisions, row.nameAsBilled, checkedNames),
      ...peopleInCast,
    ]),
  });
  const rowsWithOpenMatches = checkedRows.filter((row) => {
    const { matches, decision, linkedElsewhere } = getMatchProps(row);
    return getOpenMatches(matches, decision, linkedElsewhere).length > 0;
  });
  // A new member's answers count as part of adding them, which is a change already
  const hasUnsavedAnswers = members.some(
    (row) =>
      row.id &&
      isChecked(row) &&
      hasAnswers(getDecision(decisions, row.nameAsBilled)),
  );

  // Compared by value, so changes that are undone don't count
  const hasUnsavedChanges =
    newNames.trim() !== '' ||
    isReading ||
    uploadCount > 0 ||
    hasUnsavedAnswers ||
    JSON.stringify(cast) !==
      JSON.stringify(getSavedCast(castMembers, castList));
  useWarnBeforeLeaving(hasUnsavedChanges);

  const setMembers = (
    update: (members: MemberRowState[]) => MemberRowState[],
  ) => setCast((prev) => ({ ...prev, members: update(prev.members) }));

  const setRoles = (update: (roles: RoleRowState[]) => RoleRowState[]) =>
    setCast((prev) => ({ ...prev, roles: update(prev.roles) }));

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
    if (changes.nameAsBilled !== undefined) {
      const oldName =
        members.find((row) => row.key === key)?.nameAsBilled ?? '';
      const newName = changes.nameAsBilled;
      setDecisions((current) => renameDecision(current, oldName, newName));
    }
    setMembers((prev) =>
      prev.map((row) => (row.key === key ? { ...row, ...changes } : row)),
    );
  };

  const trackUpload = async (upload: () => Promise<void>) => {
    setUploadCount((count) => count + 1);
    try {
      await upload();
    } finally {
      setUploadCount((count) => count - 1);
    }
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

  const handleAddMemberForRole = (roleKey: string, name: string) => {
    const memberKey = createKey();
    setCast((prev) => addMemberForRole(prev, roleKey, name, memberKey));
  };

  /** Adds an empty role at a position in the billing order, ready to type into */
  const insertRole = (index: number) => {
    const key = createKey();
    const newRole: RoleRowState = {
      ...createRoleRow(key),
      // With nobody to choose yet, it starts with the field for a new person's name
      ...(members.length === 0 && { newMemberName: '' }),
    };
    // Rendered right away, so the new row is there to focus
    flushSync(() => {
      setRoles((prev) => prev.toSpliced(index, 0, newRole));
    });
    jumpToField(`${key}-role`);
  };

  const handleCastListFound = (found: FoundRole[], mode: ImportMode) => {
    const keyPrefix = createKey();
    // Rendered right away, so the roles are there to scroll to
    flushSync(() => {
      setCast((prev) => importCastList(prev, found, { mode, keyPrefix }));
      setRoleErrors({});
    });
    jumpTo(rolesHeading.current);
  };

  const similarMembers = findSimilarMembers(members).filter(
    ({ key }) => !differentPeople.includes(key),
  );
  const hasSavedCast = castMembers.length > 0;
  const newMemberKeys = new Set(
    hasSavedCast ? members.filter(({ id }) => !id).map(({ key }) => key) : [],
  );

  const jumpToField = (id: string) => {
    const input = form.current?.querySelector<HTMLInputElement>(
      `#${CSS.escape(id)}`,
    );
    input?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    input?.focus({ preventScroll: true });
  };

  const sortedMembers = sortMembersByName(members);
  const memberKeysWithRoles = new Set(roles.map((row) => row.memberKey));
  const membersWithoutRoles = members.filter(
    ({ key }) => !memberKeysWithRoles.has(key),
  );

  // Uses onSubmit rather than a form action because React resets the form after
  // an action, which visually resets controlled checkboxes and selects on a failed save
  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    // Saving starts the form over, which would silently drop these names
    const unfinishedRole = roles.find((row) => row.newMemberName?.trim());
    if (newNames.trim() || unexpectedNames.length > 0 || unfinishedRole) {
      if (unfinishedRole) jumpToField(`${unfinishedRole.key}-newMember`);
      toast({
        title: 'Some names haven’t been added',
        description: 'Add or clear the new names, then save again.',
        type: 'error',
      });
      return;
    }
    const submittedRoles = roles.filter((row) => !isUnusedRole(row));

    startTransition(async () => {
      const result = await saveCast({
        performanceId,
        members: members.map((row) => ({
          ...memberFromRow(row),
          ...(isChecked(row) && toPersonFields(decisions, row.nameAsBilled)),
        })),
        roles: submittedRoles.map((row) => roleFromRow(row, members)),
      });
      if (result.saved) {
        toast({ title: 'Cast saved', type: 'success' });
        // Where the buttons for headshots and bios are, for the next step
        jumpTo(membersHeading.current);
        return;
      }
      setMemberErrors(
        Object.fromEntries(
          result.memberErrors.map((errors, i) => [members[i].key, errors]),
        ),
      );
      setRoleErrors(
        Object.fromEntries(
          result.roleErrors.map((errors, i) => [submittedRoles[i].key, errors]),
        ),
      );
      toast({
        title: 'Could not save cast',
        description: result.message,
        type: 'error',
      });
    });
  };

  return (
    <form ref={form} onSubmit={handleSubmit} className={styles.form} noValidate>
      <header id="edit-cast" ref={title} tabIndex={-1} className={styles.title}>
        <EditTitle
          title="Edit Cast"
          performanceId={performanceId}
          performanceName={performanceName}
        />
      </header>

      <div className={styles.stickyBar}>
        {/* Repeats the title, which scrolls away, to tell apart shows open in several tabs */}
        <a
          href="#edit-cast"
          className={styles.showName}
          title={performanceName}
          aria-label={`${performanceName}, back to top`}
          onClick={(event) => {
            event.preventDefault();
            // The very top of the page, rather than the title, which the site header would cover
            window.scrollTo({ top: 0, behavior: 'smooth' });
            title.current?.focus({ preventScroll: true });
          }}
        >
          {performanceName}
        </a>
        <nav className={styles.jumpLinks} aria-label="Sections">
          {/* Scrolls to this page's own headings, because Next keeps other casts' pages hidden in
              the document, where the browser would find their headings first */}
          {[
            {
              id: 'cast-members',
              label: 'Cast members',
              count: members.length,
              heading: membersHeading,
            },
            {
              id: 'roles',
              label: 'Roles',
              count: roles.length,
              heading: rolesHeading,
            },
          ].map(({ id, label, count, heading }) => (
            <a
              key={id}
              href={`#${id}`}
              onClick={(event) => {
                event.preventDefault();
                jumpTo(heading.current);
              }}
            >
              {label} ({count})
            </a>
          ))}
        </nav>
      </div>

      <section className={styles.section}>
        <h2
          id="cast-members"
          ref={membersHeading}
          tabIndex={-1}
          className={styles.heading}
        >
          Cast members
        </h2>
        {members.length === 0 && (
          <p className={styles.intro}>
            Start with a photo of the headshots page, if there is one. The names
            from it help the AI read the cast list. Otherwise, add names here, or go
            to the roles and add each person as you go.
          </p>
        )}
        <div className={styles.addRoles}>
          <ButtonLink
            href={`/performances/${performanceId}/cast/headshots`}
            variant={members.length === 0 ? 'primary' : 'secondary'}
            onNavigate={confirmLeaving}
          >
            {members.length === 0
              ? 'Import headshots'
              : 'Import or adjust headshots'}
          </ButtonLink>
          {/* Bios are edited for the saved cast, and read ones matched to it by name */}
          {castMembers.length > 0 && (
            <ButtonLink
              href={`/performances/${performanceId}/cast/bios`}
              // Stands out as the next step once there are roles, until someone has a bio
              variant={
                castList.length > 0 && castMembers.every(({ bio }) => !bio)
                  ? 'primary'
                  : 'secondary'
              }
              onNavigate={confirmLeaving}
            >
              Import or edit bios
            </ButtonLink>
          )}
        </div>
        {members.length > 0 && (
          <ul className={styles.rows}>
            {members.map((row) => (
              <MemberRow
                key={row.key}
                row={row}
                performanceName={performanceName}
                disabled={isPending}
                errors={memberErrors[row.key]}
                hasRole={memberKeysWithRoles.has(row.key)}
                isNew={newMemberKeys.has(row.key)}
                onChange={(changes) => updateMember(row.key, changes)}
                onDelete={() => deleteMember(row.key)}
                trackUpload={trackUpload}
              >
                {isChecked(row) && (
                  <PersonMatchSuggestion
                    name={row.nameAsBilled}
                    {...getMatchProps(row)}
                    ownHeadshot={
                      row.headshotUrl && (
                        <Headshot
                          name={row.nameAsBilled}
                          imageUrl={row.headshotUrl}
                          alt=""
                          size="lg"
                        />
                      )
                    }
                    disabled={isPending}
                    onLink={(match) =>
                      setDecisions((current) =>
                        linkPerson(current, row.nameAsBilled, match),
                      )
                    }
                    onUnlink={() =>
                      setDecisions((current) =>
                        unlinkPerson(current, row.nameAsBilled),
                      )
                    }
                    onReject={(match) =>
                      setDecisions((current) =>
                        rejectPerson(current, row.nameAsBilled, match),
                      )
                    }
                    onUnreject={(personId) =>
                      setDecisions((current) =>
                        unrejectPerson(current, row.nameAsBilled, personId),
                      )
                    }
                    onRename={(nameAsBilled) =>
                      updateMember(row.key, { nameAsBilled })
                    }
                  />
                )}
              </MemberRow>
            ))}
          </ul>
        )}
        {hasSavedCast && (
          <MatchCheck
            checks={savedChecks}
            isChecking={isChecking}
            openCount={rowsWithOpenMatches.length}
            includeRejected={includeRejected}
            disabled={isPending}
            onCheck={() => setSavedChecks((count) => count + 1)}
            onIncludeRejectedChange={setIncludeRejected}
          />
        )}
        <AddNames
          key={formVersion}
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
        <h2
          id="roles"
          ref={rolesHeading}
          tabIndex={-1}
          className={styles.heading}
        >
          Roles, in billing order
        </h2>
        <CastListPhoto
          key={formVersion}
          performanceId={performanceId}
          hasRoles={roles.some((row) => !isUnusedRole(row))}
          isNextStep={members.length > 0 && roles.length === 0}
          disabled={isPending}
          isReading={isReading}
          onReadingChange={setIsReading}
          onFound={handleCastListFound}
        >
          <SimilarNames
            similar={similarMembers}
            onCombine={(similar, nameAsBilled) =>
              setCast((prev) => combineMembers(prev, similar, nameAsBilled))
            }
            onKeepBoth={({ key }) =>
              setDifferentPeople((prev) => [...prev, key])
            }
          />
          {rowsWithOpenMatches.length > 0 && (
            <div className={styles.unexpected} role="status">
              <p className={styles.unexpectedMessage}>
                {rowsWithOpenMatches.length === 1
                  ? 'This name may be someone from another show.'
                  : `These ${rowsWithOpenMatches.length} names may be people from other shows.`}{' '}
                Check them under Cast members, or save without deciding.
              </p>
              <ul className={styles.unexpectedList}>
                {rowsWithOpenMatches.map(({ key, nameAsBilled }) => (
                  <li key={key}>
                    <Button
                      variant="ghost"
                      size="sm"
                      // Their suggestions are under their name
                      onClick={() => jumpToField(`${key}-nameAsBilled`)}
                    >
                      {nameAsBilled}
                    </Button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </CastListPhoto>
        {roles.length > 0 && (
          <ol className={styles.rows}>
            {roles.map((row, index) => (
              <RoleRow
                key={row.key}
                row={row}
                members={sortedMembers}
                errors={roleErrors[row.key]}
                isNewMember={newMemberKeys.has(row.memberKey)}
                isFirst={index === 0}
                isLast={index === roles.length - 1}
                onChange={(changes) => updateRole(row.key, changes)}
                onAddMember={(name) => handleAddMemberForRole(row.key, name)}
                onAddBelow={() => insertRole(index + 1)}
                onMove={(offset) => moveRole(index, offset)}
                onDelete={() => deleteRole(row.key)}
              />
            ))}
          </ol>
        )}
        <div className={styles.addRoles}>
          <Button
            variant="secondary"
            onClick={() => insertRole(roles.length)}
          >
            Add role
          </Button>
          {membersWithoutRoles.length > 0 && (
            <Button
              variant="secondary"
              onClick={() =>
                addRoles(membersWithoutRoles.map(({ key }) => key))
              }
            >
              {`Add a role for everyone without one (${membersWithoutRoles.length})`}
            </Button>
          )}
        </div>
      </section>

      <div className={styles.formActions}>
        <Button
          variant="secondary"
          onClick={() => router.push(`/performances/${performanceId}`)}
          disabled={isPending}
        >
          {hasUnsavedChanges ? 'Cancel' : 'Done'}
        </Button>
        <Button type="submit" disabled={isPending || isReading || uploadCount > 0}>
          {isPending
            ? 'Saving...'
            : uploadCount > 0
              ? 'Uploading headshot…'
              : 'Save cast'}
        </Button>
      </div>
    </form>
  );
}
