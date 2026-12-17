'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { type SaveCastPayload, ZSaveCastPayload } from '@/types/cast';
import castService from '@/server/services/cast.service';
import { redirectIfNotAuthed } from '@/server/auth/session';

export type CastMemberErrors = { nameAsBilled?: string };
export type CastRoleErrors = { nameAsBilled?: string; role?: string };

export type SaveCastFailure = {
  message: string;
  /** Field errors by position in the submitted members */
  memberErrors: CastMemberErrors[];
  /** Field errors by position in the submitted roles */
  roleErrors: CastRoleErrors[];
};

/** Saves the entire cast, then redirects to the performance. Only returns on failure. */
export async function saveCast(
  data: SaveCastPayload,
): Promise<SaveCastFailure> {
  await redirectIfNotAuthed();

  const result = ZSaveCastPayload.safeParse(data);

  if (!result.success) {
    const { members, roles } = z.treeifyError(result.error).properties ?? {};
    return {
      message:
        members?.errors[0] ??
        roles?.errors[0] ??
        'Please fix the highlighted fields',
      // `items` is sparse: Array.from fills the gaps left by valid rows
      memberErrors: Array.from(members?.items ?? [], (member) => ({
        nameAsBilled: member?.properties?.nameAsBilled?.errors[0],
      })),
      roleErrors: Array.from(roles?.items ?? [], (role) => ({
        nameAsBilled: role?.properties?.nameAsBilled?.errors[0],
        role: role?.properties?.role?.errors[0],
      })),
    };
  }

  const { performanceId } = result.data;
  try {
    await castService.saveCast(result.data);
  } catch (error) {
    return {
      message: error instanceof Error ? error.message : 'Could not save cast',
      memberErrors: [],
      roleErrors: [],
    };
  }
  revalidatePath(`/performances/${performanceId}`);
  revalidatePath(`/performances/${performanceId}/cast/edit`);
  redirect(`/performances/${performanceId}`);
}
