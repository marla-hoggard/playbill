import type { DbCastCredit } from '@/types/cast';
import type { DbPerformance } from '@/types/performance';

/** Formats a YYYY-MM-DD date, ex: "Jan 15, 2024" */
export function formatDate(date: string): string {
  const [year, month, day] = date.split('-').map(Number);
  return new Date(year, month - 1, day).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/** A user's full name, ex: "Jane Doe" */
export function formatFullName(firstName: string, lastName: string): string {
  return `${firstName} ${lastName}`;
}

/** "City, State", or "City, Country" for places without a state */
export function formatLocation({
  city,
  state,
  country,
}: Pick<DbPerformance, 'city' | 'state' | 'country'>): string {
  return `${city}, ${state === 'NA' ? country : state}`;
}

/** The role, marked "u/s" when played as an understudy */
export function formatRole({
  role,
  isUnderstudy,
  performed,
}: Pick<DbCastCredit, 'role' | 'isUnderstudy' | 'performed'>): string {
  return isUnderstudy && performed ? `u/s ${role}` : role;
}
