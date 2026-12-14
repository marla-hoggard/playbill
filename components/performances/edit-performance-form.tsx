'use client';

import { useActionState, useCallback, useEffect, useState } from 'react';
import { updatePerformance } from '@/actions/performances';
import { useToast } from '@/components/ui/Toast/toast';
import Input from '@/components/ui/Input/input';
import SelectMenu from '@/components/ui/SelectMenu/select-menu';
import StateSelectMenu from '@/components/ui/StateSelectMenu/state-select-menu';
import DateInput from '@/components/ui/DateInput/date-input';
import TimeInput from '@/components/ui/TimeInput/time-input';
import Button from '@/components/ui/Button/button';
import type { FormActionState } from '@/actions/types';
import type {
  CreatePerformanceData,
  UpdatePerformanceData,
  CompletePerformance,
} from '@/types/performance';
import styles from './create-performance-form.module.css';
import { PERFORMANCE_LEVELS } from '@/types/constants';

interface EditPerformanceFormProps {
  performance: CompletePerformance;
  users: { id: string; firstName: string }[];
}

function initialValuesFromPerformance(
  performance: CompletePerformance,
): CreatePerformanceData {
  return {
    name: performance.name,
    venue: performance.venue ?? '',
    city: performance.city,
    state: performance.state,
    country: performance.country,
    level: performance.level,
    datePerformed: performance.datePerformed,
    timePerformed: performance.timePerformed ?? undefined,
    seenBy: performance.seenBy.map((s) => s.userId),
  };
}

const initialState: FormActionState<UpdatePerformanceData> = {
  message: null,
  fieldErrors: {},
  success: false,
};

export function EditPerformanceForm({
  performance,
  users,
}: EditPerformanceFormProps) {
  const { toast } = useToast();
  const initialValues = initialValuesFromPerformance(performance);
  const [state, formAction, isPending] = useActionState(
    updatePerformance.bind(null, performance.id),
    initialState,
  );
  const [values, setValues] = useState<CreatePerformanceData>(initialValues);

  const handleChange = useCallback(
    (key: keyof CreatePerformanceData, value: string) => {
      setValues((prev) => ({ ...prev, [key]: value }));
    },
    [],
  );

  const toggleSeenBy = useCallback((userId: string) => {
    setValues((prev) => {
      const seenBy = prev.seenBy.includes(userId)
        ? prev.seenBy.filter((id) => id !== userId)
        : [...prev.seenBy, userId];
      return { ...prev, seenBy };
    });
  }, []);

  useEffect(() => {
    if (state.success) {
      toast({ title: 'Performance updated', type: 'success' });
      return;
    }
    if (state.message) {
      toast({
        title: 'Could not update performance',
        description: state.message,
        type: 'error',
      });
    }
  }, [state, toast]);

  const fieldError = (key: keyof CreatePerformanceData): string | undefined =>
    state.fieldErrors[key]?.[0];

  return (
    <form action={formAction} className={styles.form} noValidate>
      <h1 className={styles.title}>Edit Performance</h1>
      <p className={styles.subtitle}>Update the details of this performance.</p>

      <Input
        id="name"
        name="name"
        label="Show name"
        value={values.name}
        onChange={(value) => handleChange('name', value)}
        required
        autoComplete="off"
        error={fieldError('name')}
      />

      <Input
        id="venue"
        name="venue"
        label="Venue"
        value={values.venue ?? ''}
        onChange={(value) => handleChange('venue', value)}
        error={fieldError('venue')}
      />

      <Input
        id="city"
        name="city"
        label="City"
        value={values.city}
        onChange={(value) => handleChange('city', value)}
        required
        error={fieldError('city')}
      />

      <StateSelectMenu
        id="state"
        name="state"
        label="State"
        value={values.state}
        onChange={(value) => handleChange('state', value)}
        required
        error={fieldError('state')}
      />

      <Input
        id="country"
        name="country"
        label="Country"
        value={values.country}
        onChange={(value) => handleChange('country', value)}
        required
        error={fieldError('country')}
      />

      <SelectMenu
        id="level"
        name="level"
        label="Level"
        value={values.level ?? ''}
        onChange={(value) => handleChange('level', value)}
        error={fieldError('level')}
      >
        <option value="">Select a level</option>
        {PERFORMANCE_LEVELS.map((level) => (
          <option key={level} value={level}>
            {level}
          </option>
        ))}
      </SelectMenu>

      <DateInput
        id="datePerformed"
        name="datePerformed"
        label="Date performed"
        value={values.datePerformed}
        onChange={(value) => handleChange('datePerformed', value)}
        required
        error={fieldError('datePerformed')}
      />

      <TimeInput
        id="timePerformed"
        name="timePerformed"
        label="Time performed"
        value={values.timePerformed ?? '19:30'}
        onChange={(value) => handleChange('timePerformed', value)}
        error={fieldError('timePerformed')}
      />

      <section className={styles.seenByGroup}>
        <h2 className={styles.seenByTitle}>Seen by</h2>
        <p className={styles.seenByHint}>
          Select the users who saw this performance.
        </p>
        <div className={styles.checkboxList}>
          {users.map((user) => {
            const checked = values.seenBy.includes(user.id);
            return (
              <label key={user.id} className={styles.checkboxLabel}>
                <input
                  type="checkbox"
                  name="seenBy"
                  value={user.id}
                  checked={checked}
                  onChange={() => toggleSeenBy(user.id)}
                />
                {user.firstName}
              </label>
            );
          })}
        </div>
        {fieldError('seenBy') && (
          <span className={styles.errorMessage}>{fieldError('seenBy')}</span>
        )}
      </section>

      <Button type="submit" disabled={isPending}>
        {isPending ? 'Saving...' : 'Save changes'}
      </Button>
    </form>
  );
}
