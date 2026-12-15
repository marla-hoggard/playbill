'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { type SetCastListPayload, ZSetCastListPayload } from '@/types/cast';
import castService from '@/server/services/cast.service';

export type CastCreditErrors = { nameAsBilled?: string; role?: string };

export type SetCastListFailure = {
  message: string;
  /** Field errors by position in the submitted cast list */
  creditErrors: CastCreditErrors[];
};

/** Saves the full cast list, then redirects to the performance. Only returns on failure. */
export async function setCastList(
  data: SetCastListPayload,
): Promise<SetCastListFailure> {
  const result = ZSetCastListPayload.safeParse(data);

  if (!result.success) {
    const castListErrors = z.treeifyError(result.error).properties?.castList;
    return {
      message: castListErrors?.errors[0] ?? 'Please fix the highlighted fields',
      // `items` is sparse: Array.from fills the gaps left by valid credits
      creditErrors: Array.from(castListErrors?.items ?? [], (credit) => ({
        nameAsBilled: credit?.properties?.nameAsBilled?.errors[0],
        role: credit?.properties?.role?.errors[0],
      })),
    };
  }

  const { performanceId } = result.data;
  try {
    await castService.setCastList(result.data);
  } catch (error) {
    return {
      message: error instanceof Error ? error.message : 'Could not save cast',
      creditErrors: [],
    };
  }
  revalidatePath(`/performances/${performanceId}`);
  revalidatePath(`/performances/${performanceId}/cast/edit`);
  redirect(`/performances/${performanceId}`);
}
