import type { WriteCastMember, WriteCastRole } from '@/types/cast';
import type {
  PerformanceCastCredit,
  PerformanceCastMember,
} from '@/types/performance';

/** The editable state of one cast member in the cast form */
export interface MemberRow {
  /** Identifies the row within the form, since new rows have no id yet */
  key: string;
  id?: string;
  nameAsBilled: string;
  /** null when there is no bio and the user hasn't chosen to add one */
  bio: string | null;
  headshotUrl: string | null;
  /** Added by reading a photo of the cast list, so replacing that list removes them again */
  isFromCastList?: boolean;
}

/** The editable state of one role in the cast form */
export interface RoleRow {
  key: string;
  id?: string;
  /** The `key` of the member who plays it, or empty if not chosen yet */
  memberKey: string;
  /** What's typed so far while adding someone new to play it. Omitted when not adding anyone. */
  newMemberName?: string;
  role: string;
  isUnderstudy: boolean;
  /** null when it's unknown whether they performed */
  performed: boolean | null;
}

export function createMemberRow(key: string, nameAsBilled: string): MemberRow {
  return { key, nameAsBilled, bio: null, headshotUrl: null };
}

export function createRoleRow(key: string, memberKey = ''): RoleRow {
  return { key, memberKey, role: '', isUnderstudy: false, performed: true };
}

export function rowFromMember({
  id,
  nameAsBilled,
  bio,
  headshotUrl,
}: PerformanceCastMember): MemberRow {
  return { key: id, id, nameAsBilled, bio: bio || null, headshotUrl };
}

export function rowFromCredit({
  id,
  castMemberId,
  role,
  isUnderstudy,
  performed,
}: PerformanceCastCredit): RoleRow {
  return {
    key: id,
    id,
    memberKey: castMemberId,
    role,
    isUnderstudy,
    performed,
  };
}

/** Members in alphabetical order by full name, to find one in a menu */
export function sortMembersByName(members: MemberRow[]): MemberRow[] {
  return members.toSorted((a, b) => a.nameAsBilled.localeCompare(b.nameAsBilled, 'en'));
}

/** True for a new row without a role typed into it, which is skipped on save */
export function isUnusedRole(row: RoleRow): boolean {
  return !row.id && !row.role.trim();
}

export function memberFromRow({
  key: _key,
  isFromCastList: _isFromCastList,
  bio,
  ...member
}: MemberRow): WriteCastMember {
  return { ...member, bio: bio?.trim() || null };
}

export function roleFromRow(
  { key: _key, newMemberName: _newMemberName, memberKey, ...role }: RoleRow,
  members: MemberRow[],
): WriteCastRole {
  const member = members.find(({ key }) => key === memberKey);
  return { ...role, nameAsBilled: member?.nameAsBilled ?? '' };
}
