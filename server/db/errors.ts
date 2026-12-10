import 'server-only';
import { DatabaseError } from 'pg';

export const PG = {
  UNIQUE_VIOLATION: '23505',
  FOREIGN_KEY_VIOLATION: '23503',
  NOT_NULL_VIOLATION: '23502',
  CHECK_VIOLATION: '23514',
  SERIALIZATION_FAILURE: '40001',
  DEADLOCK_DETECTED: '40P01',
} as const;

export type DbError =
  | { kind: 'unique'; constraint: string }
  | { kind: 'foreign_key'; constraint: string }
  | { kind: 'check'; constraint: string }
  | { kind: 'not_null'; column: string }
  | { kind: 'retryable' }
  | { kind: 'other'; code: string };

export function getPgError(err: unknown): DatabaseError | null {
  for (let cur = err; cur instanceof Error; cur = cur.cause) {
    if (cur instanceof DatabaseError) return cur;
  }
  return null;
}

export function classifyDbError(err: unknown): DbError | null {
  const pg = getPgError(err);
  if (!pg) return null;

  const constraint = pg.constraint ?? '';
  switch (pg.code) {
    case PG.UNIQUE_VIOLATION:
      return { kind: 'unique', constraint };
    case PG.FOREIGN_KEY_VIOLATION:
      return { kind: 'foreign_key', constraint };
    case PG.CHECK_VIOLATION:
      return { kind: 'check', constraint };
    case PG.NOT_NULL_VIOLATION:
      return { kind: 'not_null', column: pg.column ?? '' };
    case PG.SERIALIZATION_FAILURE:
    case PG.DEADLOCK_DETECTED:
      return { kind: 'retryable' };
    default:
      return { kind: 'other', code: pg.code ?? 'unknown' };
  }
}
