'use client';

import { useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft as ArrowLeftIcon,
  ArrowRight as ArrowRightIcon,
  Plus as PlusIcon,
} from 'lucide-react';
import { importHeadshots } from '@/actions/cast';
import Button from '@/components/ui/Button/button';
import ButtonLink from '@/components/ui/Button/button-link';
import PhotoButtons from '@/components/ui/PhotoButtons/photo-buttons';
import ProgressSteps from '@/components/ui/ProgressSteps/progress-steps';
import {
  type ProgressStep,
  useProgressSteps,
} from '@/components/ui/ProgressSteps/use-progress-steps';
import { useToast } from '@/components/ui/Toast/toast';
import {
  confirmLeaving,
  useWarnBeforeLeaving,
} from '@/components/layout/unsaved-changes';
import EditTitle from '@/components/performances/edit-title/edit-title';
import {
  getDecision,
  getLinkedElsewhere,
  getOpenMatches,
  linkPerson,
  type MatchDecisions,
  rejectPerson,
  renameDecision,
  toPersonFields,
  unlinkPerson,
  unrejectPerson,
} from '@/components/performances/person-match/match-decisions';
import PersonMatchSuggestion from '@/components/performances/person-match/person-match';
import { usePossibleMatches } from '@/components/performances/person-match/use-possible-matches';
import { createStraightShape, insetShape, readPixels } from '@/lib/crop-image';
import { findByName, getNameKey } from '@/lib/match-names';
import { postForm } from '@/lib/post-form';
import { copyToMemory } from '@/lib/read-file';
import { resizeImage } from '@/lib/resize-image';
import { snapCorners, toGrayImage } from '@/lib/snap-corners';
import { uploadImage } from '@/lib/upload-image';
import { ZFindHeadshotsResult } from '@/types/ai';
import type { PerformanceCastMember } from '@/types/performance';
import CropReview from './crop-review';
import { LocalImage } from './crop-view';
import HeadshotCropper, { renderHeadshots } from './headshot-cropper';
import PageOverview from './page-overview';
import type { ReviewHeadshot } from './review-headshot';
import SavedHeadshots from './saved-headshots';
import styles from './headshot-import.module.css';

/**
 * How far each outline is moved inward, as a fraction of the headshot. Snapped corners land on the
 * outer edge of the printed border, so this trims off the border line and any sliver of page.
 */
const AI_TRIM = 0.015;
/**
 * Keeps the full detail of a phone photo, so headshots can be cropped from it again later.
 * Also the detail the corners are snapped at.
 */
const PAGE_MAX_EDGE = 4096;
/**
 * Below this share of sides snapped to a printed edge, the crops are likely off, so trying again
 * with the precise model is offered. Pictures without borders, on a page of the same shade, don't snap.
 */
const MIN_SNAPPED_SHARE = 0.75;
const PARALLEL_UPLOADS = 4;
/** Where a headshot the AI missed starts, for the user to drag into place */
const NEW_HEADSHOT_SHAPE = createStraightShape([
  { x: 0.4, y: 0.4 },
  { x: 0.6, y: 0.4 },
  { x: 0.6, y: 0.62 },
  { x: 0.4, y: 0.62 },
]);

const FINDING_STEP: ProgressStep = {
  text: 'Finding headshots…',
  slowText:
    'Still finding headshots. The AI may be busy, so this can take up to two minutes.',
};

interface HeadshotImportProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
}

/** The two review steps: the whole page with names, then each crop */
type Step = 'page' | 'crops';

type Status =
  | { type: 'idle' }
  | { type: 'reading' }
  | { type: 'finding' }
  | { type: 'review'; step: Step }
  | { type: 'saving' };

/** Which headshot is open in the cropper, or a new one the AI missed */
type Editing = { key: string } | { type: 'new' };

let nextKey = 0;
const createKey = () => `headshot-${nextKey++}`;

/**
 * Finds the headshots on a photo of a playbill page with AI, then reviews them in two steps: the
 * whole page with each outline numbered beside its name, then each headshot straightened and
 * cropped. Saves them to the cast, each keeping its outline on the page so it can be cropped again
 * later from the saved headshots below.
 */
export default function HeadshotImport({
  performanceId,
  performanceName,
  castMembers,
}: HeadshotImportProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [page, setPage] = useState<File | null>(null);
  const [headshots, setHeadshots] = useState<ReviewHeadshot[]>([]);
  const [status, setStatus] = useState<Status>({ type: 'idle' });
  /** What's happening while reading, finding or saving */
  const progress = useProgressSteps();
  /** How long the AI took, to show with the results */
  const [seconds, setSeconds] = useState(0);
  /** The copy of the page sent to the AI, kept to try again with */
  const [aiImage, setAiImage] = useState<Blob | null>(null);
  /** Whether the last try used the precise model, so there's no better model to offer */
  const [usedPrecise, setUsedPrecise] = useState(false);
  /** The last try failed, or found headshots whose edges mostly couldn't be snapped */
  const [problem, setProblem] = useState<'failed' | 'edges' | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  /** Shown beside the review steps' buttons, which are far below the import's messages */
  const [reviewError, setReviewError] = useState<string | null>(null);
  /** Headshots were just saved, so the next step is offered */
  const [hasSaved, setHasSaved] = useState(false);
  const [editing, setEditing] = useState<Editing | null>(null);
  const [showNameErrors, setShowNameErrors] = useState(false);
  /** What the user said about people from other shows each new name may be, saved with them */
  const [decisions, setDecisions] = useState<MatchDecisions>({});
  const request = useRef<AbortController>(null);
  const reviewTop = useRef<HTMLDivElement>(null);
  const savedPrompt = useRef<HTMLDivElement>(null);
  // Next hides the page rather than unmounting it when the user leaves. This stops the server
  // asking the AI for headshots they're no longer waiting for.
  useEffect(() => () => request.current?.abort(), []);
  const isBusy = ['reading', 'finding', 'saving'].includes(status.type);
  // Headshots found on a page but not saved yet. Saved headshots are adjusted and saved one at a time.
  const hasUnsavedChanges =
    status.type === 'review' || status.type === 'saving';
  useWarnBeforeLeaving(hasUnsavedChanges);
  // Saving shows the crops it's uploading
  const step: Step | null =
    status.type === 'review'
      ? status.step
      : status.type === 'saving'
        ? 'crops'
        : null;

  const reset = () => {
    setPage(null);
    setAiImage(null);
    setProblem(null);
    setUsedPrecise(false);
    setHeadshots([]);
    setStatus({ type: 'idle' });
    setReviewError(null);
    setShowNameErrors(false);
    setDecisions({});
  };

  const startRequest = (): AbortSignal => {
    const controller = new AbortController();
    request.current = controller;
    return controller.signal;
  };

  const findHeadshots = async (
    original: File,
    image: Blob,
    precise: boolean,
    signal: AbortSignal,
  ) => {
    setStatus({ type: 'finding' });
    setProblem(null);
    setUsedPrecise(precise);
    const started = Date.now();
    const body = new FormData();
    body.append('image', image, original.name);
    body.append('performanceId', performanceId);
    if (precise) body.append('precise', 'true');
    const result = ZFindHeadshotsResult.parse(
      await postForm('/api/ai/headshots', body, { signal }),
    );

    if (result.headshots.length) {
      progress.next({
        text: `Found ${countHeadshots(result.headshots)}. Cropping…`,
      });
    }

    // The AI's corners are rough, so each is moved onto the picture's printed edge in the photo
    const pixels = await readPixels(original, PAGE_MAX_EDGE);
    const gray =
      pixels && toGrayImage(pixels.data, pixels.width, pixels.height);
    const snapped = result.headshots.map(({ corners }) =>
      gray ? snapCorners(gray, corners) : { corners, snappedSides: 0 },
    );
    const snappedSides = snapped.reduce(
      (sum, { snappedSides: sides }) => sum + sides,
      0,
    );
    const shapes = snapped.map(({ corners }) =>
      insetShape(createStraightShape(corners), AI_TRIM),
    );
    if (
      !snapped.length ||
      snappedSides / (snapped.length * 4) < MIN_SNAPPED_SHARE
    ) {
      setProblem('edges');
    }
    const rendered = await renderHeadshots(original, shapes);
    setHeadshots(
      result.headshots.map(({ name }, i) => ({
        key: createKey(),
        name,
        shape: shapes[i],
        ...rendered[i],
      })),
    );
    setSeconds((Date.now() - started) / 1000);
    setStatus({ type: 'review', step: 'page' });
  };

  /** Asks the AI, showing what went wrong if it fails, and keeping any headshots already found */
  const find = async (
    original: File,
    image: Blob,
    precise: boolean,
    signal: AbortSignal,
  ) => {
    const hadHeadshots = headshots.length > 0;
    try {
      await findHeadshots(original, image, precise, signal);
    } catch (findError) {
      if (signal.aborted) {
        if (hadHeadshots) setStatus({ type: 'review', step: 'page' });
        else reset();
        return;
      }
      console.error('Could not find headshots:', findError);
      setImportError(
        findError instanceof Error
          ? findError.message
          : 'Something went wrong. Please try again.',
      );
      setProblem('failed');
      setStatus(
        hadHeadshots ? { type: 'review', step: 'page' } : { type: 'idle' },
      );
    }
  };

  const handleFile = async (file: File) => {
    setImportError(null);
    setHasSaved(false);
    reset();
    setStatus({ type: 'reading' });
    progress.start({ text: 'Preparing photo…' });
    const signal = startRequest();
    try {
      if (!file.type.startsWith('image/'))
        throw new Error('Please choose an image');
      const original = await copyToMemory(file);
      // The AI reads a 2000px copy as well as the original, and it uploads much faster.
      // Headshots are cropped in this browser, so it has to be able to read the photo.
      const image = await resizeImage(original);
      if (!image) {
        throw new Error(
          'This browser can’t read this photo. Please choose a JPEG or PNG.',
        );
      }
      setPage(original);
      setAiImage(image);
      progress.next(FINDING_STEP);
      await find(original, image, false, signal);
    } catch (readError) {
      console.error('Could not read the photo:', readError);
      setImportError(
        readError instanceof Error
          ? readError.message
          : 'Something went wrong. Please try again.',
      );
      setStatus({ type: 'idle' });
    }
  };

  const tryAgain = (precise: boolean) => {
    if (!page || !aiImage) return;
    setImportError(null);
    setReviewError(null);
    progress.start(FINDING_STEP);
    void find(page, aiImage, precise, startRequest());
  };

  const update = (key: string, changes: Partial<ReviewHeadshot>) =>
    setHeadshots((current) =>
      current.map((h) => (h.key === key ? { ...h, ...changes } : h)),
    );
  const rename = (key: string, name: string) => {
    const oldName = headshots.find((h) => h.key === key)?.name ?? '';
    setDecisions((current) => renameDecision(current, oldName, name));
    update(key, { name });
  };

  /**
   * Only names that aren't in this cast are asked about. Someone already in it has their person,
   * and linking a different one would merge the two, which isn't what reviewing a page is for.
   */
  const isNewName = (name: string) =>
    !!name.trim() && !findByName(name, castMembers);
  const { getMatches } = usePossibleMatches(
    performanceId,
    step
      ? headshots
          .filter(({ name }) => isNewName(name))
          .map(({ name }) => ({ name }))
      : [],
  );
  const getMatchProps = (name: string) => {
    const decision = getDecision(decisions, name);
    const linkedElsewhere = getLinkedElsewhere(
      decisions,
      name,
      headshots.map((h) => h.name),
    );
    const matches = getMatches(name);
    return { matches, decision, linkedElsewhere };
  };
  const namesWithOpenMatches = headshots.filter(({ name }) => {
    if (!isNewName(name)) return false;
    const { matches, decision, linkedElsewhere } = getMatchProps(name);
    return getOpenMatches(matches, decision, linkedElsewhere).length > 0;
  }).length;

  const renderMatch = (
    { key, name, image }: ReviewHeadshot,
    fullWidth = false,
  ) =>
    isNewName(name) && (
      <PersonMatchSuggestion
        name={name}
        {...getMatchProps(name)}
        ownHeadshot={
          image && <LocalImage image={image} className={styles.preview} />
        }
        disabled={isBusy}
        fullWidth={fullWidth}
        onLink={(match) =>
          setDecisions((current) => linkPerson(current, name, match))
        }
        onUnlink={() => setDecisions((current) => unlinkPerson(current, name))}
        onReject={(match) =>
          setDecisions((current) => rejectPerson(current, name, match))
        }
        onUnreject={(personId) =>
          setDecisions((current) => unrejectPerson(current, name, personId))
        }
        onRename={(newName) => rename(key, newName)}
      />
    );
  const remove = (key: string) =>
    setHeadshots((current) => current.filter((h) => h.key !== key));

  const nameErrors = getNameErrors(headshots);

  /** Names can be edited on either step, so problems are shown on whichever one is open */
  const checkNames = (): boolean => {
    setShowNameErrors(true);
    if (!Object.keys(nameErrors).length) return true;
    setReviewError('Please fix the highlighted names');
    return false;
  };

  /**
   * Opens a review step from its top. The buttons between steps are below a long list, so the next
   * step would otherwise start scrolled down.
   */
  const goToStep = (nextStep: Step) => {
    // Rendered right away, so it scrolls within the new step's height
    flushSync(() => {
      setReviewError(null);
      setStatus({ type: 'review', step: nextStep });
    });
    reviewTop.current?.scrollIntoView();
  };

  const goToCrops = () => {
    if (!checkNames()) return;
    goToStep('crops');
  };

  const save = async () => {
    if (!page || !checkNames()) return;
    if (headshots.some(({ image }) => !image)) {
      setReviewError(
        'Please adjust the headshots that couldn’t be cropped, or remove them',
      );
      return;
    }
    setReviewError(null);

    try {
      setStatus({ type: 'saving' });
      progress.start({ text: 'Uploading the page photo…' });
      const pageUrl = await uploadImage(page, {
        kind: 'rawHeadshots',
        labels: { show: performanceName, originalFilename: page.name },
        maxEdge: PAGE_MAX_EDGE,
      });

      let uploaded = 0;
      const getUploadStep = () => ({
        text: `Uploading headshots (${uploaded} of ${headshots.length} done)…`,
      });
      progress.next(getUploadStep());
      const headshotUrls = await mapInParallel(
        headshots,
        PARALLEL_UPLOADS,
        async ({ name, image }) => {
          if (!image) throw new Error('A headshot has no image');
          const upload = () =>
            uploadImage(image, {
              kind: 'headshot',
              labels: { show: performanceName, originalFilename: name },
            });
          // Tried twice, so one dropped request on a phone doesn't fail a page of uploads.
          // Uploads are named by their contents, so a retry never makes a duplicate.
          const url = await upload().catch(upload);
          uploaded++;
          progress.update(getUploadStep());
          return url;
        },
      );

      progress.next({ text: 'Saving…' });
      const result = await importHeadshots({
        performanceId,
        members: headshots.map(({ name, shape }, i) => ({
          nameAsBilled: name.trim(),
          // The user has reviewed every name, including the ones marked New
          isConfirmedNew: true,
          ...(isNewName(name) && toPersonFields(decisions, name)),
          headshotUrl: headshotUrls[i],
          headshotSource: { version: 1, pageUrl, shape },
        })),
      });
      if (!result.saved) throw new Error(result.message);

      toast({
        type: 'success',
        title: `Saved ${countHeadshots(headshots)}`,
      });
      // Rendered right away, to scroll to what's next. The save button is below all the crops, so
      // once they're gone, the user would be left further down, among the saved headshots.
      flushSync(() => {
        reset();
        setHasSaved(true);
      });
      savedPrompt.current?.scrollIntoView({ block: 'center' });
      router.refresh();
    } catch (saveError) {
      console.error('Could not save headshots:', saveError);
      setReviewError(
        saveError instanceof Error
          ? saveError.message
          : 'Could not save the headshots',
      );
      setStatus({ type: 'review', step: 'crops' });
    }
  };

  const editingHeadshot =
    editing && 'key' in editing
      ? headshots.find((h) => h.key === editing.key)
      : null;
  const count = countHeadshots(headshots);
  const reviewErrorMessage = reviewError && (
    <p className={styles.error} role="alert">
      {reviewError}
    </p>
  );
  const addButton = (
    <Button
      variant="secondary"
      size="sm"
      disabled={isBusy}
      onClick={() => setEditing({ type: 'new' })}
    >
      <PlusIcon size={16} aria-hidden /> Add a headshot the AI missed
    </Button>
  );

  return (
    <div className={styles.headshotImport}>
      <header>
        <EditTitle
          title="Headshots"
          performanceId={performanceId}
          performanceName={performanceName}
        />
        <Link
          href={`/performances/${performanceId}/cast/edit`}
          className={styles.backLink}
          onNavigate={confirmLeaving}
        >
          Back to Edit Cast
        </Link>
      </header>

      <section className={styles.section}>
        <h2 className={styles.heading}>Import from a photo</h2>
        <p className={styles.intro}>
          Take or choose a photo of the page of headshots. The AI finds each
          headshot and the name under it, then you can check them before saving.
        </p>

        <PhotoButtons
          label={page ? 'Choose another photo' : 'Choose photo'}
          variant={page || hasSaved ? 'secondary' : 'primary'}
          disabled={isBusy}
          loading={status.type === 'reading'}
          onPick={handleFile}
        />

        {hasSaved && (
          <div ref={savedPrompt} className={styles.saved}>
            <p className={styles.intro}>
              Headshots saved. Choose another photo if there are more, or go on
              to the cast list.
            </p>
            <ButtonLink href={`/performances/${performanceId}/cast/edit#roles`}>
              Next: cast list <ArrowRightIcon size={16} aria-hidden />
            </ButtonLink>
          </div>
        )}

        {/* A <div> because the steps are a list */}
        <div
          ref={reviewTop}
          className={styles.status}
          role="status"
          aria-atomic={false}
        >
          {isBusy && <ProgressSteps steps={progress.steps} />}
          {step === 'page' &&
            `Found ${count} in ${seconds.toFixed(1)}s. Check that each one is outlined, in order, with the right name.`}
          {status.type === 'review' &&
            step === 'crops' &&
            'Check each crop and adjust any that need it.'}
        </div>
        {step && namesWithOpenMatches > 0 && (
          <p className={styles.notice}>
            {namesWithOpenMatches === 1
              ? '1 name may be someone from another show.'
              : `${namesWithOpenMatches} names may be people from other shows.`}{' '}
            Check the ones marked “Seen before?”, or save without deciding.
          </p>
        )}
        {importError && (
          <p className={styles.error} role="alert">
            {importError}
          </p>
        )}
        {problem && page && aiImage && !isBusy && (
          <div className={styles.retry}>
            {problem === 'edges' && (
              <p className={styles.notice}>
                {headshots.length
                  ? 'The edges of many headshots couldn’t be found in the photo, so their crops may be off.'
                  : 'No headshots were found.'}
                {!usedPrecise &&
                  ' The precise model may do better, but it allows only a few tries a day.'}
              </p>
            )}
            <div className={styles.actions}>
              {problem === 'failed' && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => tryAgain(usedPrecise)}
                >
                  Try again
                </Button>
              )}
              {!usedPrecise && (
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => tryAgain(true)}
                >
                  Try the precise model
                </Button>
              )}
            </div>
          </div>
        )}

        {page && step === 'page' && (
          <>
            <PageOverview
              page={page}
              headshots={headshots}
              castMembers={castMembers}
              nameErrors={showNameErrors ? nameErrors : {}}
              disabled={isBusy}
              renderMatch={renderMatch}
              onRename={rename}
              onRemove={remove}
            />
            {reviewErrorMessage}
            <div className={styles.actions}>
              {addButton}
              <Button
                size="sm"
                disabled={isBusy || headshots.length === 0}
                onClick={goToCrops}
              >
                Next: check crops <ArrowRightIcon size={16} aria-hidden />
              </Button>
            </div>
          </>
        )}

        {step === 'crops' && (
          <>
            <CropReview
              headshots={headshots}
              castMembers={castMembers}
              nameErrors={showNameErrors ? nameErrors : {}}
              disabled={isBusy}
              renderMatch={(headshot) => renderMatch(headshot, true)}
              onRename={rename}
              onAdjust={(key) => setEditing({ key })}
              onRemove={remove}
            />
            {reviewErrorMessage}
            <div className={styles.actions}>
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => goToStep('page')}
              >
                <ArrowLeftIcon size={16} aria-hidden /> Back to the page
              </Button>
              {addButton}
              <Button
                size="sm"
                disabled={isBusy || headshots.length === 0}
                onClick={save}
              >
                {/* The progress itself rather than a spinner, since a large page takes a while */}
                {status.type === 'saving'
                  ? progress.steps.at(-1)?.text
                  : `Save ${count}`}
              </Button>
            </div>
          </>
        )}
      </section>

      <SavedHeadshots
        performanceId={performanceId}
        performanceName={performanceName}
        castMembers={castMembers}
      />

      {page && editing && (
        <HeadshotCropper
          page={page}
          shape={editingHeadshot?.shape ?? NEW_HEADSHOT_SHAPE}
          title={
            editingHeadshot
              ? `Adjust ${editingHeadshot.name || 'headshot'}`
              : 'Add a headshot'
          }
          onCrop={async (shape, rendered) => {
            if (editingHeadshot) {
              update(editingHeadshot.key, { shape, ...rendered });
            } else {
              // Added last, and named on the page step, where a missing name sends the user back
              setHeadshots((current) => [
                ...current,
                { key: createKey(), name: '', shape, ...rendered },
              ]);
            }
            setEditing(null);
          }}
          onCancel={() => setEditing(null)}
          onUnreadable={() => {
            setEditing(null);
            // Adjust can be anywhere in the list, so no one place on the page is sure to be in view
            toast({
              type: 'error',
              title: 'This browser can’t show this photo to adjust it.',
            });
          }}
        />
      )}
    </div>
  );
}

const countHeadshots = ({ length }: unknown[]) =>
  `${length} ${length === 1 ? 'headshot' : 'headshots'}`;

/** Each headshot needs a name that no other headshot on the page has */
function getNameErrors(headshots: ReviewHeadshot[]): Record<string, string> {
  const errors: Record<string, string> = {};
  const seen = new Set<string>();
  for (const { key, name } of headshots) {
    const nameKey = getNameKey(name);
    if (!nameKey) errors[key] = 'Name is required';
    else if (seen.has(nameKey)) errors[key] = 'Another headshot has this name';
    seen.add(nameKey);
  }
  return errors;
}

/** Runs `task` on every item, at most `limit` at a time, keeping the results in order */
async function mapInParallel<T, R>(
  items: T[],
  limit: number,
  task: (item: T) => Promise<R>,
): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await task(items[i]);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}
