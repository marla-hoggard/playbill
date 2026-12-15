import type { WriteCastCredit } from '@/types/cast';
import type { PerformanceCastCredit } from '@/types/performance';

/** The editable state of one cast credit in the cast form */
export interface CastRow {
  /** Identifies the row within the form, since new rows have no credit id yet */
  key: string;
  id?: string;
  personId?: string;
  nameAsBilled: string;
  role: string;
  /** null when there is no bio and the user hasn't chosen to add one */
  bio: string | null;
  isUnderstudy: boolean;
  /** null when it's unknown whether they performed */
  performed: boolean | null;
  headshotUrl: string | null;
}

export function createBlankRow(key: string): CastRow {
  return {
    key,
    nameAsBilled: '',
    role: '',
    bio: null,
    isUnderstudy: false,
    performed: true,
    headshotUrl: null,
  };
}

export function rowFromCredit(credit: PerformanceCastCredit): CastRow {
  return { ...credit, key: credit.id, bio: credit.bio || null };
}

/** True for a new row with nothing typed into it, which is skipped on save */
export function isUnusedRow(row: CastRow): boolean {
  return !row.id && !`${row.nameAsBilled}${row.role}${row.bio ?? ''}`.trim();
}

export function creditFromRow(row: CastRow): WriteCastCredit {
  const { key: _key, ...credit } = row;
  return { ...credit, bio: row.bio?.trim() || null };
}
