'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { type FormActionState } from '@/actions/types';
import {
  type CreatePerformanceData,
  type UpdatePerformanceData,
  ZCreatePerformanceData,
  ZUpdatePerformanceData,
} from '@/types/performance';
import performanceService from '@/server/services/performance.service';
import { redirectIfNotAuthed } from '@/server/auth/session';

function performanceDataFromFormData(formData: FormData) {
  const imageUrl = formData.get('imageUrl');

  return {
    name: formData.get('name'),
    venue: formData.get('venue'),
    city: formData.get('city'),
    state: formData.get('state'),
    country: formData.get('country'),
    level: formData.get('level'),
    datePerformed: formData.get('datePerformed'),
    timePerformed: formData.get('timePerformed'),
    // Empty means no cover. Missing means leave it as is.
    imageUrl: imageUrl === '' ? null : (imageUrl ?? undefined),
    seenBy: formData.getAll('seenBy'),
  };
}

/**
 * Checks the form without saving it, so a cover isn't uploaded for a form that can't be saved.
 * Returns null when there are no errors.
 */
export async function getPerformanceFieldErrors(
  formData: FormData,
): Promise<FormActionState<CreatePerformanceData>['fieldErrors'] | null> {
  const result = ZCreatePerformanceData.safeParse(
    performanceDataFromFormData(formData),
  );
  return result.success ? null : z.flattenError(result.error).fieldErrors;
}

export async function createPerformance(
  formData: FormData,
): Promise<FormActionState<CreatePerformanceData>> {
  await redirectIfNotAuthed();

  const data = performanceDataFromFormData(formData);
  const result = ZCreatePerformanceData.safeParse(data);

  if (!result.success) {
    const { fieldErrors } = z.flattenError(result.error);
    return {
      message: null,
      fieldErrors,
      success: false,
    };
  }

  let performance;
  try {
    performance = await performanceService.createPerformance(result.data);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Could not create performance';
    return {
      message,
      fieldErrors: {},
      success: false,
    };
  }
  revalidatePath('/performances');
  redirect(`/performances/${performance.id}`);
}

export async function deletePerformance(
  _prevState: FormActionState<{ id: string }>,
  formData: FormData,
): Promise<FormActionState<{ id: string }>> {
  await redirectIfNotAuthed();

  const id = formData.get('id') as string;

  if (!id) {
    return {
      message: 'Performance ID is required',
      fieldErrors: {},
      success: false,
    };
  }

  try {
    await performanceService.deletePerformance(id);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Could not delete performance';
    return {
      message,
      fieldErrors: {},
      success: false,
    };
  }
  revalidatePath('/performances');
  redirect('/performances');
}

export async function updatePerformance(
  id: string,
  formData: FormData,
): Promise<FormActionState<UpdatePerformanceData>> {
  await redirectIfNotAuthed();

  const data = performanceDataFromFormData(formData);

  const result = ZUpdatePerformanceData.safeParse(data);

  if (!result.success) {
    const { fieldErrors } = z.flattenError(result.error);
    return {
      message: null,
      fieldErrors,
      success: false,
    };
  }

  try {
    await performanceService.updatePerformance(id, result.data);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Could not update performance';
    return {
      message,
      fieldErrors: {},
      success: false,
    };
  }
  revalidatePath(`/performances/${id}`);
  revalidatePath(`/performances/${id}/edit`);
  revalidatePath('/performances');
  redirect(`/performances/${id}`);
}
