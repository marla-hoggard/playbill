'use server';

import { z } from 'zod';
import { redirect } from 'next/navigation';
import { type FormActionState } from '@/actions/types';
import {
  type CreatePerformanceData,
  ZCreatePerformanceData,
} from '@/types/performance';
import performanceService from '@/server/services/performance.service';

export async function createPerformance(
  _prevState: FormActionState<CreatePerformanceData>,
  formData: FormData,
): Promise<FormActionState<CreatePerformanceData>> {
  const result = ZCreatePerformanceData.safeParse({
    name: formData.get('name'),
    venue: formData.get('venue'),
    city: formData.get('city'),
    state: formData.get('state'),
    country: formData.get('country'),
    level: formData.get('level'),
    datePerformed: formData.get('datePerformed'),
    timePerformed: formData.get('timePerformed'),
    seenBy: formData.getAll('seenBy'),
  });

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
  redirect(`/performances/${performance.id}`);
}
