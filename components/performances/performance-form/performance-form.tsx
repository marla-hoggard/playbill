import { unstable_cache } from 'next/cache';
import { PerformanceFormClient } from './performance-form-client';
import userService from '@/server/services/user.service';
import type { FormActionState } from '@/actions/types';
import type { CreatePerformanceData, UpdatePerformanceData } from '@/types/performance';

const getCachedUsers = unstable_cache(
  async () => userService.getAllUsers(),
  ['playbill-users'],
  { revalidate: false, tags: ['playbill-users'] },
);

interface PerformanceFormProps {
  initialValues: Omit<CreatePerformanceData, 'seenBy'> & { seenBy?: string[] };
  action: (
    state: FormActionState<UpdatePerformanceData>,
    formData: FormData,
  ) => Promise<FormActionState<UpdatePerformanceData>>;
  title: string;
  subtitle: string;
  submitLabel: string;
  successTitle: string;
  errorTitle: string;
  cancelHref: string;
}

export async function PerformanceForm({
  initialValues,
  action,
  title,
  subtitle,
  submitLabel,
  successTitle,
  errorTitle,
  cancelHref,
}: PerformanceFormProps) {
  const users = (await getCachedUsers()).map((user) => ({
    id: user.id,
    firstName: user.firstName,
  }));

  const resolvedInitialValues: CreatePerformanceData = {
    ...initialValues,
    seenBy: initialValues.seenBy ?? users.map((user) => user.id),
  };

  return (
    <PerformanceFormClient
      users={users}
      initialValues={resolvedInitialValues}
      action={action}
      title={title}
      subtitle={subtitle}
      submitLabel={submitLabel}
      successTitle={successTitle}
      errorTitle={errorTitle}
      cancelHref={cancelHref}
    />
  );
}