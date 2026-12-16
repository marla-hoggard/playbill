'use client';

import { useCallback, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { useToast } from '@/components/ui/Toast/toast';
import Input from '@/components/ui/Input/input';
import SelectMenu from '@/components/ui/SelectMenu/select-menu';
import StateSelectMenu from '@/components/ui/StateSelectMenu/state-select-menu';
import DateInput from '@/components/ui/DateInput/date-input';
import TimeInput from '@/components/ui/TimeInput/time-input';
import Button from '@/components/ui/Button/button';
import ImageUpload, {
  type ImageUploadValue,
} from '@/components/ui/ImageUpload/image-upload';
import { getPerformanceFieldErrors } from '@/actions/performances';
import type { FormActionState } from '@/actions/types';
import { ImageTooLargeError, uploadImage } from '@/lib/upload-image';
import type {
  CreatePerformanceData,
  UpdatePerformanceData,
} from '@/types/performance';
import styles from './performance-form.module.css';
import { PERFORMANCE_LEVELS } from '@/types/constants';

interface PerformanceFormClientProps {
  users: { id: string; firstName: string }[];
  initialValues: CreatePerformanceData;
  action: (
    formData: FormData,
  ) => Promise<FormActionState<UpdatePerformanceData>>;
  title: string;
  subtitle: string;
  submitLabel: string;
  errorTitle: string;
  cancelHref: string;
}

export function PerformanceFormClient({
  users,
  initialValues,
  action,
  title,
  subtitle,
  submitLabel,
  errorTitle,
  cancelHref,
}: PerformanceFormClientProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [isPending, startTransition] = useTransition();
  const [fieldErrors, setFieldErrors] = useState<
    FormActionState<UpdatePerformanceData>['fieldErrors']
  >({});
  const [values, setValues] = useState<CreatePerformanceData>(initialValues);
  const [cover, setCover] = useState<ImageUploadValue>(
    initialValues.imageUrl ?? null,
  );
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [hasTime, setHasTime] = useState(initialValues.timePerformed != null);
  const [prevInitialValues, setPrevInitialValues] = useState(initialValues);

  // Resolves a bug where the form is stale if you edit twice in a row
  if (initialValues !== prevInitialValues) {
    setPrevInitialValues(initialValues);
    setValues(initialValues);
    setCover(initialValues.imageUrl ?? null);
    setHasTime(initialValues.timePerformed != null);
    setFieldErrors({});
  }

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

  const addTime = useCallback(() => {
    setHasTime(true);
    setValues((prev) => ({ ...prev, timePerformed: '19:30' }));
  }, []);

  const removeTime = useCallback(() => {
    setHasTime(false);
    setValues((prev) => ({ ...prev, timePerformed: null }));
  }, []);

  const handleCancel = useCallback(() => {
    router.push(cancelHref);
  }, [cancelHref, router]);

  /** Returns the uploaded cover's URL, or null after showing the user what went wrong */
  const uploadCover = async (
    file: File,
    formData: FormData,
  ): Promise<string | null> => {
    try {
      const errors = await getPerformanceFieldErrors(formData);
      setFieldErrors(errors ?? {});
      if (errors) return null;

      setIsUploadingCover(true);
      const url = await uploadImage(file, {
        kind: 'cover',
        labels: {
          show: values.name.slice(0, 200),
          originalFilename: file.name.slice(0, 200),
        },
      });
      // If saving fails after this, trying again won't repeat the upload
      setCover(url);
      return url;
    } catch (error) {
      console.error('Cover upload failed:', error);
      toast({
        title: errorTitle,
        description:
          error instanceof ImageTooLargeError
            ? error.message
            : 'The cover photo could not be uploaded. Please try again.',
        type: 'error',
      });
      return null;
    } finally {
      setIsUploadingCover(false);
    }
  };

  // Uses onSubmit rather than a form action because React resets the form after
  // an action, which visually resets controlled checkboxes and selects on a failed save
  const handleSubmit = (event: React.SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formData = new FormData(event.currentTarget);

    startTransition(async () => {
      let imageUrl = cover;
      if (imageUrl instanceof File) {
        const uploadedUrl = await uploadCover(imageUrl, formData);
        if (!uploadedUrl) return;
        imageUrl = uploadedUrl;
      }
      formData.set('imageUrl', imageUrl ?? '');

      const result = await action(formData);
      setFieldErrors(result.fieldErrors);
      if (result.message) {
        toast({
          title: errorTitle,
          description: result.message,
          type: 'error',
        });
      }
    });
  };

  const fieldError = (key: keyof CreatePerformanceData): string | undefined =>
    fieldErrors[key]?.[0];

  return (
    <form onSubmit={handleSubmit} className={styles.form} noValidate>
      <h1 className={styles.title}>{title}</h1>
      <p className={styles.subtitle}>{subtitle}</p>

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

      <ImageUpload
        label="Cover photo"
        value={cover}
        onChange={setCover}
        error={fieldError('imageUrl')}
        disabled={isPending}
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

      {hasTime ? (
        <>
          <TimeInput
            id="timePerformed"
            name="timePerformed"
            label="Time performed"
            value={values.timePerformed ?? '19:30'}
            onChange={(value) => handleChange('timePerformed', value)}
            error={fieldError('timePerformed')}
          />
          <Button
            type="button"
            className={styles.timeToggle}
            onClick={removeTime}
          >
            Remove time
          </Button>
        </>
      ) : (
        <Button type="button" className={styles.timeToggle} onClick={addTime}>
          Add a time
        </Button>
      )}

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

      <div className={styles.actions}>
        <Button
          type="button"
          className={styles.cancelButton}
          onClick={handleCancel}
          disabled={isPending}
        >
          Cancel
        </Button>
        <Button
          type="submit"
          className={styles.submitButton}
          disabled={isPending}
        >
          {isUploadingCover
            ? 'Uploading cover...'
            : isPending
              ? 'Saving...'
              : submitLabel}
        </Button>
      </div>
    </form>
  );
}
