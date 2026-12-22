'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X as XIcon } from 'lucide-react';
import { importBios } from '@/actions/cast';
import Badge from '@/components/ui/Badge/badge';
import Button from '@/components/ui/Button/button';
import ButtonLink from '@/components/ui/Button/button-link';
import Disclosure from '@/components/ui/Disclosure/disclosure';
import PhotoButtons from '@/components/ui/PhotoButtons/photo-buttons';
import ProgressSteps from '@/components/ui/ProgressSteps/progress-steps';
import { useProgressSteps } from '@/components/ui/ProgressSteps/use-progress-steps';
import SelectMenu from '@/components/ui/SelectMenu/select-menu';
import Textarea from '@/components/ui/Textarea/textarea';
import { useToast } from '@/components/ui/Toast/toast';
import { confirmLeaving, useWarnBeforeLeaving } from '@/components/layout/unsaved-changes';
import EditTitle from '@/components/performances/edit-title/edit-title';
import { BioText } from '@/components/performances/bio-text/bio-text';
import { postForm } from '@/lib/post-form';
import { copyToMemory } from '@/lib/read-file';
import { resizeImage } from '@/lib/resize-image';
import { MAX_BIO_PHOTOS, ZFindBiosResult } from '@/types/ai';
import type { PerformanceCastMember } from '@/types/performance';
import {
  type BioTarget,
  findMembersWithoutBios,
  getBioErrors,
  matchBios,
  NEW_MEMBER,
  type ReviewBio,
  toImportPayload,
} from './review-bios';
import styles from './bio-import.module.css';

interface BioImportProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
}

type Status = 'idle' | 'adding' | 'reading' | 'review' | 'saving';

/** A photo of a bio page, kept in this browser to read and to check the bios against */
interface PagePhoto {
  key: string;
  file: File;
}

let nextKey = 0;
const createKey = (prefix: string) => `${prefix}-${nextKey++}`;

const countBios = (count: number) => `${count} ${count === 1 ? 'bio' : 'bios'}`;

/**
 * Reads the bios on photos of a playbill's bio pages with AI, for the user to check and edit
 * before saving. Each bio goes to the cast member with that name, replacing any bio they have,
 * and nobody else is changed. Anyone who isn't in the cast, usually the creative team, is left
 * out unless the user adds them or gives their bio to a member whose name was misread.
 * The photos stay in this browser and aren't uploaded or saved.
 */
export default function BioImport({ performanceId, performanceName, castMembers }: BioImportProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [photos, setPhotos] = useState<PagePhoto[]>([]);
  const [bios, setBios] = useState<ReviewBio[]>([]);
  const [status, setStatus] = useState<Status>('idle');
  /** How long the AI took, to show with the results */
  const [seconds, setSeconds] = useState(0);
  /** Which model read the bios, to show with the results */
  const [readBy, setReadBy] = useState<{ model: string; isBackupModel: boolean } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const progress = useProgressSteps();
  const request = useRef<AbortController>(null);
  // Next hides the page rather than unmounting it when the user leaves. This stops the server
  // asking the AI for bios nobody is waiting for.
  useEffect(() => () => request.current?.abort(), []);

  const isBusy = status === 'adding' || status === 'reading' || status === 'saving';
  useWarnBeforeLeaving(status === 'review' || status === 'saving' || status === 'reading');

  if (!castMembers.length) {
    return (
      <div className={styles.bioImport}>
        <Header performanceId={performanceId} performanceName={performanceName} />
        <p className={styles.intro}>
          Add the cast first, from the headshots or the cast list. Bios are matched to the cast by
          name.
        </p>
        <div className={styles.actions}>
          <ButtonLink href={`/performances/${performanceId}/cast/headshots`}>Import headshots</ButtonLink>
          <ButtonLink href={`/performances/${performanceId}/cast/edit#roles`} variant="secondary">
            Edit cast
          </ButtonLink>
        </div>
      </div>
    );
  }

  const addPhoto = async (picked: File) => {
    setError(null);
    setStatus('adding');
    try {
      if (!picked.type.startsWith('image/')) throw new Error('Please choose an image');
      const file = await copyToMemory(picked);
      setPhotos((current) => [...current, { key: createKey('page'), file }]);
    } catch (addError) {
      console.error('Could not add the photo:', addError);
      setError(addError instanceof Error ? addError.message : 'Could not add this photo');
    } finally {
      setStatus(bios.length ? 'review' : 'idle');
    }
  };

  const removePhoto = (key: string) =>
    setPhotos((current) => current.filter((photo) => photo.key !== key));

  const read = async () => {
    const hadBios = bios.length > 0;
    const controller = new AbortController();
    request.current = controller;
    setError(null);
    setShowErrors(false);
    setStatus('reading');
    progress.start({ text: photos.length === 1 ? 'Preparing photo…' : 'Preparing photos…' });
    try {
      const body = new FormData();
      for (const { file } of photos) {
        const image = await resizeImage(file);
        if (!image) {
          throw new Error(`This browser can’t read ${file.name}. Please choose a JPEG or PNG.`);
        }
        body.append('image', image, file.name);
      }
      body.append('performanceId', performanceId);
      progress.next({
        text: 'Reading the bios…',
        slowText: 'Still reading the bios. The AI may be busy, so this can take up to two minutes.',
      });
      const started = Date.now();
      const result = ZFindBiosResult.parse(
        await postForm('/api/ai/bios', body, { signal: controller.signal }),
      );
      if (controller.signal.aborted) return;
      if (!result.bios.length) throw new Error('No bios were found in these photos.');
      setSeconds((Date.now() - started) / 1000);
      setReadBy({ model: result.model, isBackupModel: result.isBackupModel });
      setBios(matchBios(result.bios, castMembers, createKey('read')));
      setStatus('review');
    } catch (readError) {
      if (controller.signal.aborted) return;
      console.error('Could not read the bios:', readError);
      setError(readError instanceof Error ? readError.message : 'Something went wrong. Please try again.');
      setStatus(hadBios ? 'review' : 'idle');
    }
  };

  const update = (key: string, changes: Partial<ReviewBio>) =>
    setBios((current) => current.map((bio) => (bio.key === key ? { ...bio, ...changes } : bio)));

  const errors = getBioErrors(bios, castMembers);
  const toSave = bios.filter(({ target }) => target !== null);

  const save = async () => {
    setShowErrors(true);
    if (Object.keys(errors).length) {
      setError('Please fix the highlighted bios');
      return;
    }
    if (!toSave.length) {
      setError('There are no bios to save');
      return;
    }
    setError(null);
    setStatus('saving');
    try {
      const result = await importBios(toImportPayload(performanceId, bios, castMembers));
      if (!result.saved) throw new Error(result.message);
      toast({ type: 'success', title: `Saved ${countBios(toSave.length)}` });
      router.push(`/performances/${performanceId}`);
    } catch (saveError) {
      console.error('Could not save bios:', saveError);
      setError(saveError instanceof Error ? saveError.message : 'Could not save the bios');
      setStatus('review');
    }
  };

  const matched = bios.filter(({ matchedId }) => matchedId !== null);
  const others = bios.filter(({ matchedId }) => matchedId === null);
  const withoutBios = findMembersWithoutBios(bios, castMembers);
  const membersById = new Map(castMembers.map((member) => [member.id, member]));
  const hasRead = status === 'review' || status === 'saving';

  return (
    <div className={styles.bioImport}>
      <Header performanceId={performanceId} performanceName={performanceName} />

      <section className={styles.section}>
        <h2 className={styles.heading}>Import from photos</h2>
        <p className={styles.intro}>
          Take or choose a photo of each bio page, in page order, including any inserts. The AI reads
          each bio, then you can check and edit them before saving. Saving replaces the bios of
          the people on these pages, and leaves everyone else as they are.
        </p>
        {photos.length > 0 && (
          // Focusable, so it can be scrolled with the keyboard
          <ol className={styles.photos} aria-label="Bio pages, in order" tabIndex={0}>
            {photos.map(({ key, file }, i) => (
              <li key={key} className={styles.photo}>
                <PhotoPreview file={file} alt={`Page ${i + 1}`} />
                <span className={styles.pageNumber}>Page {i + 1}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  aria-label={`Remove page ${i + 1}`}
                  disabled={isBusy}
                  onClick={() => removePhoto(key)}
                >
                  <XIcon size={16} aria-hidden />
                </Button>
              </li>
            ))}
          </ol>
        )}
        <div className={styles.actions}>
          {photos.length < MAX_BIO_PHOTOS && (
            <PhotoButtons
              label={photos.length ? 'Add the next page' : 'Choose photo'}
              variant={photos.length ? 'secondary' : 'primary'}
              disabled={isBusy}
              loading={status === 'adding'}
              onPick={addPhoto}
            />
          )}
          {photos.length > 0 && (
            <Button
              type="button"
              size="sm"
              variant={hasRead ? 'secondary' : 'primary'}
              disabled={isBusy}
              onClick={read}
            >
              {/* The progress itself rather than a spinner, since reading takes a while */}
              {status === 'reading'
                ? 'Reading the bios…'
                : hasRead
                  ? 'Read the pages again'
                  : photos.length === 1
                    ? 'Read the bios'
                    : `Read the bios on ${photos.length} pages`}
            </Button>
          )}
        </div>
        {/* A <div> because the steps are a list */}
        <div className={styles.status} role="status" aria-atomic={false}>
          {status === 'reading' && <ProgressSteps steps={progress.steps} />}
          {hasRead &&
            `Read ${countBios(bios.length)} in ${seconds.toFixed(1)}s by ${readBy?.model ?? 'the AI'}${readBy?.isBackupModel ? ', the backup model' : ', the main model'}. Check them against the photos, then save.`}
        </div>
        {hasRead && readBy?.isBackupModel && (
          <p className={styles.notice}>
            The main model was unavailable, so the backup model, {readBy.model}, read these pages.
            It reads bios less accurately, especially italics, so check each one closely, or read
            the pages again later to try the main model.
          </p>
        )}
        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}
      </section>

      {hasRead && (
        <>
          <section className={styles.section}>
            <h2 className={styles.heading}>Cast bios ({matched.length})</h2>
            <p className={styles.hint}>
              Words between asterisks, as in *Wicked*, are shown in italics.
            </p>
            <ul className={styles.bios}>
              {matched.map((bio) => (
                <MatchedBio
                  key={bio.key}
                  bio={bio}
                  member={bio.matchedId ? membersById.get(bio.matchedId) : undefined}
                  error={showErrors ? errors[bio.key] : undefined}
                  disabled={isBusy}
                  onChange={(changes) => update(bio.key, changes)}
                />
              ))}
            </ul>
            {withoutBios.length > 0 && (
              <p className={styles.hint}>
                No bio read for {withoutBios.map(({ nameAsBilled }) => nameAsBilled).join(', ')}.
                Their bios stay as they are.
              </p>
            )}
          </section>

          {others.length > 0 && (
            <section className={styles.section}>
              <h2 className={styles.heading}>Not in the cast ({others.length})</h2>
              <p className={styles.intro}>
                These names don’t match anyone in the cast. They’re usually the creative team, and
                are left out. If one is a cast member whose name was read differently, choose them,
                or add someone who belongs in the cast.
              </p>
              <ul className={styles.bios}>
                {others.map((bio) => (
                  <OtherBio
                    key={bio.key}
                    bio={bio}
                    castMembers={castMembers}
                    error={showErrors ? errors[bio.key] : undefined}
                    onChange={(changes) => update(bio.key, changes)}
                  />
                ))}
              </ul>
            </section>
          )}

          <div className={styles.formActions}>
            <Button
              type="button"
              variant="secondary"
              disabled={isBusy}
              onClick={() => router.push(`/performances/${performanceId}`)}
            >
              Cancel
            </Button>
            <Button type="button" disabled={isBusy || !toSave.length} onClick={save}>
              {status === 'saving' ? 'Saving…' : `Save ${countBios(toSave.length)}`}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}

function Header({ performanceId, performanceName }: { performanceId: string; performanceName: string }) {
  return (
    <header>
      <EditTitle title="Bios" performanceId={performanceId} performanceName={performanceName} />
      <Link
        href={`/performances/${performanceId}/cast/edit`}
        className={styles.backLink}
        onNavigate={confirmLeaving}
      >
        Back to Edit Cast
      </Link>
    </header>
  );
}

interface MatchedBioProps {
  bio: ReviewBio;
  member: PerformanceCastMember | undefined;
  error?: string;
  disabled: boolean;
  onChange: (changes: Partial<ReviewBio>) => void;
}

/** A bio for someone in the cast, saved unless the user leaves it out */
function MatchedBio({ bio, member, error, disabled, onChange }: MatchedBioProps) {
  const name = member?.nameAsBilled ?? bio.name;
  const isLeftOut = bio.target === null;

  return (
    <li className={styles.bio}>
      <div className={styles.bioHeader}>
        <span className={styles.name}>{name}</span>
        {bio.role && <span className={styles.role}>{bio.role}</span>}
        {bio.name !== name && <span className={styles.role}>Read as “{bio.name}”</span>}
        {member?.bio && !isLeftOut && (
          <Badge variant="warning">{bio.bio.trim() ? 'Replaces saved bio' : 'Removes saved bio'}</Badge>
        )}
        <Button
          type="button"
          variant="ghost"
          size="sm"
          className={styles.toggle}
          disabled={disabled}
          aria-label={isLeftOut ? `Save the bio for ${name}` : `Leave out the bio for ${name}`}
          onClick={() => onChange({ target: isLeftOut ? bio.matchedId : null })}
        >
          {isLeftOut ? 'Save it after all' : 'Leave out'}
        </Button>
      </div>
      {isLeftOut ? (
        <p className={styles.hint}>Left out. {name}’s bio stays as it is.</p>
      ) : (
        <>
          <Textarea
            id={`${bio.key}-bio`}
            name={`${bio.key}-bio`}
            label={`Bio for ${name}`}
            value={bio.bio}
            onChange={(text) => onChange({ bio: text })}
            error={error}
            rows={5}
          />
          {!bio.bio.trim() && (
            <p className={styles.hint}>
              {member?.bio
                ? `Saving with no text removes ${name}’s saved bio.`
                : `${name} will have no bio.`}
            </p>
          )}
          {member?.bio && (
            <Disclosure label="Saved bio">
              <BioText text={member.bio} className={styles.savedBio} />
            </Disclosure>
          )}
        </>
      )}
    </li>
  );
}

interface OtherBioProps {
  bio: ReviewBio;
  castMembers: PerformanceCastMember[];
  error?: string;
  onChange: (changes: Partial<ReviewBio>) => void;
}

/** A bio for someone who isn't in the cast, left out unless the user places it */
function OtherBio({ bio, castMembers, error, onChange }: OtherBioProps) {
  const member = castMembers.find(({ id }) => id === bio.target);

  return (
    <li className={styles.bio}>
      <div className={styles.bioHeader}>
        <span className={styles.name}>{bio.name}</span>
        {bio.role && <span className={styles.role}>{bio.role}</span>}
        {member?.bio && <Badge variant="warning">Replaces saved bio</Badge>}
      </div>
      <SelectMenu
        id={`${bio.key}-target`}
        name={`${bio.key}-target`}
        label="Save this bio"
        inline
        value={bio.target ?? ''}
        onChange={(value) => onChange({ target: toTarget(value) })}
      >
        <option value="">No, leave it out</option>
        <option value={NEW_MEMBER}>Add {bio.name} to the cast</option>
        <optgroup label="For a cast member">
          {castMembers.map(({ id, nameAsBilled }) => (
            <option key={id} value={id}>
              {nameAsBilled}
            </option>
          ))}
        </optgroup>
      </SelectMenu>
      {bio.target === null ? (
        <Disclosure label="Bio">
          <BioText text={bio.bio} className={styles.savedBio} />
        </Disclosure>
      ) : (
        <Textarea
          id={`${bio.key}-bio`}
          name={`${bio.key}-bio`}
          label={member ? `Bio for ${member.nameAsBilled}` : `Bio for ${bio.name}`}
          value={bio.bio}
          onChange={(text) => onChange({ bio: text })}
          error={error}
          rows={5}
        />
      )}
    </li>
  );
}

/** The select's value, where an empty one leaves the bio out */
const toTarget = (value: string): BioTarget => value || null;

function PhotoPreview({ file, alt }: { file: File; alt: string }) {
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
    <img ref={showFile} className={styles.preview} alt={alt} />
  );
}
