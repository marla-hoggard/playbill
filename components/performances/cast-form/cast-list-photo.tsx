'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import PhotoButtons from '@/components/ui/PhotoButtons/photo-buttons';
import ProgressSteps from '@/components/ui/ProgressSteps/progress-steps';
import { useProgressSteps } from '@/components/ui/ProgressSteps/use-progress-steps';
import RadioGroup from '@/components/ui/RadioGroup/radio-group';
import { postForm } from '@/lib/post-form';
import { copyToMemory } from '@/lib/read-file';
import { resizeImage } from '@/lib/resize-image';
import { type FindCastListResult, type FoundRole, ZFindCastListResult } from '@/types/ai';
import type { ImportMode } from './cast-list-import';
import styles from './cast-form.module.css';

const MODE_OPTIONS = [
  { value: 'replace', label: 'Replace the roles below' },
  { value: 'add', label: 'Add to them, such as from a second page' },
] as const;

interface CastListPhotoProps {
  performanceId: string;
  /** Whether there are roles that a new photo would replace */
  hasRoles: boolean;
  /** Whether reading the cast list is the next thing to do */
  isNextStep: boolean;
  disabled: boolean;
  isReading: boolean;
  onReadingChange: (isReading: boolean) => void;
  onFound: (roles: FoundRole[], mode: ImportMode) => void;
  /** Anything to settle first, shown above the photo */
  children: React.ReactNode;
}

/** A photo that was read, kept to check the roles against */
interface ReadPhoto {
  file: File;
  result: FindCastListResult;
}

/**
 * Reads the roles from a photo of the cast list with AI, for the form to fill in. The photos stay
 * in this browser, to check the results against, and aren't uploaded or saved.
 */
export function CastListPhoto({
  performanceId,
  hasRoles,
  isNextStep,
  disabled,
  isReading,
  onReadingChange,
  onFound,
  children,
}: CastListPhotoProps) {
  const [mode, setMode] = useState<ImportMode>('replace');
  const [photos, setPhotos] = useState<ReadPhoto[]>([]);
  const [error, setError] = useState<string | null>(null);
  /** What's happening while reading */
  const progress = useProgressSteps();
  const request = useRef<AbortController>(null);

  // Next hides the page rather than unmounting it when the user leaves, and a late answer
  // shouldn't change a form they've left. This also stops the server asking the AI.
  useEffect(() => () => request.current?.abort(), []);

  const handlePick = async (picked: File) => {
    const controller = new AbortController();
    request.current = controller;
    // As chosen when the photo was, even if it's changed while the AI is reading
    const chosenMode = hasRoles ? mode : 'replace';
    setError(null);
    onReadingChange(true);
    progress.start({ text: 'Preparing photo…' });
    try {
      if (!picked.type.startsWith('image/')) throw new Error('Please choose an image');
      const file = await copyToMemory(picked);
      const image = await resizeImage(file);
      if (!image) {
        throw new Error('This browser can’t read this photo. Please choose a JPEG or PNG.');
      }
      progress.next({
        text: 'Reading the cast list…',
        slowText:
          'Still reading the cast list. The AI may be busy, so this can take up to two minutes.',
      });
      const body = new FormData();
      body.append('image', image, file.name);
      body.append('performanceId', performanceId);
      const result = ZFindCastListResult.parse(
        await postForm('/api/ai/cast-list', body, { signal: controller.signal }),
      );
      if (controller.signal.aborted) return;
      // Nothing to put in the form, and replacing would only empty it
      if (!result.roles.length) throw new Error('No cast list was found in this photo.');

      const photo = { file, result };
      setPhotos((current) => (chosenMode === 'add' ? [...current, photo] : [photo]));
      onFound(result.roles, chosenMode);
    } catch (readError) {
      if (controller.signal.aborted) return;
      console.error('Could not read the cast list:', readError);
      setError(
        readError instanceof Error ? readError.message : 'Something went wrong. Please try again.',
      );
    } finally {
      onReadingChange(false);
    }
  };

  const skipped = photos.flatMap(({ result }) => result.skipped);
  const latest = photos.at(-1);

  return (
    <div className={styles.castListPhoto}>
      <p className={styles.intro}>
        Take or choose a photo of the cast list page, and the AI fills in the roles for you to
        check.
      </p>
      {hasRoles && (
        <RadioGroup
          name="cast-list-mode"
          label="When a photo is read"
          options={MODE_OPTIONS}
          value={mode}
          onChange={setMode}
        />
      )}
      <PhotoButtons
        // The progress itself rather than a spinner, since reading takes a while
        label={
          isReading ? 'Reading the cast list…' : hasRoles ? 'Choose another photo' : 'Choose photo'
        }
        variant={isNextStep ? 'primary' : 'secondary'}
        disabled={disabled || isReading}
        onPick={handlePick}
      />
      {/* A <div> because the steps are a list */}
      <div className={styles.status} role="status" aria-atomic={false}>
        {isReading && <ProgressSteps steps={progress.steps} />}
        {!isReading &&
          latest &&
          `Read ${latest.result.roles.length} ${latest.result.roles.length === 1 ? 'role' : 'roles'}. Check them below, mark any understudies and who didn’t perform, then save.`}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {children}
      {photos.length > 0 && (
        <Disclosure label={photos.length === 1 ? 'Photo' : `Photos (${photos.length})`} open>
          {/* Focusable, so it can be scrolled with the keyboard */}
          <div className={styles.photos} role="group" aria-label="Cast list photos" tabIndex={0}>
            {photos.map(({ file }, i) => (
              <PagePhoto key={i} file={file} />
            ))}
          </div>
        </Disclosure>
      )}
      {skipped.length > 0 && (
        <Disclosure label="What the AI left out">
          <ul className={styles.skipped}>
            {skipped.map((section, i) => (
              <li key={i}>{section}</li>
            ))}
          </ul>
        </Disclosure>
      )}
    </div>
  );
}

function PagePhoto({ file }: { file: File }) {
  // Sets `src` here rather than in JSX so each object URL is revoked along with its <img>
  const showFile = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local file has nothing to optimize
    <img ref={showFile} className={styles.pagePhoto} alt="The cast list page" />
  );
}
