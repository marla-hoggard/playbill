'use client';

import { type ReactNode, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { X as XIcon } from 'lucide-react';
import { importBios, readPastedBios } from '@/actions/cast';
import {
  getDecision,
  getLinkedElsewhere,
  linkPerson,
  type MatchDecisions,
  rejectPerson,
  unlinkPerson,
  unrejectPerson,
} from '@/components/performances/person-match/match-decisions';
import PersonMatchSuggestion from '@/components/performances/person-match/person-match';
import { usePossibleMatches } from '@/components/performances/person-match/use-possible-matches';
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
import { type FoundBio, MAX_BIO_PHOTOS, ZFindBiosResult } from '@/types/ai';
import type { PerformanceCastMember } from '@/types/performance';
import {
  applyReadBios,
  type BioRow,
  createBioRows,
  getOtherErrors,
  isChanged,
  type OtherBio,
  type OtherTarget,
  restoreSaved,
  retargetOther,
  toImportPayload,
} from './review-bios';
import styles from './bio-import.module.css';

interface BioImportProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
}

type Status = 'idle' | 'adding' | 'reading' | 'pasting' | 'saving';

/** A photo of a bio page, kept in this browser to read and to check the bios against */
interface PagePhoto {
  key: string;
  file: File;
}

/** Where the bios on screen came from */
interface ReadBy {
  count: number;
  /** How long the AI took and which model it was. Missing for bios the user pasted. */
  ai?: { seconds: number; model: string; isBackupModel: boolean };
}

let nextKey = 0;
const createKey = (prefix: string) => `${prefix}-${nextKey++}`;

const countBios = (count: number) => `${count} ${count === 1 ? 'bio' : 'bios'}`;

/**
 * Edits every cast member's bio, each beside a preview of how it's shown, with italics. Photos of
 * the bio pages can fill them in with AI: each bio read goes to the cast member with that name,
 * replacing their bio once saved. Anyone who isn't in the cast, usually the creative team, is left
 * out unless the user adds them or gives their bio to a member whose name was misread. Saving
 * changes only the bios that were changed. The photos stay in this browser and aren't uploaded.
 *
 * Gemini blocks some pages for being too close to published text, so bios read elsewhere, such as
 * with the `read-bios` Claude skill, can be pasted in all at once instead.
 */
export default function BioImport({ performanceId, performanceName, castMembers }: BioImportProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [photos, setPhotos] = useState<PagePhoto[]>([]);
  const [rows, setRows] = useState(() => createBioRows(castMembers));
  const [others, setOthers] = useState<OtherBio[]>([]);
  /** What the user said about people from other shows each added person may be, saved with them */
  const [decisions, setDecisions] = useState<MatchDecisions>({});
  const [status, setStatus] = useState<Status>('idle');
  const [readBy, setReadBy] = useState<ReadBy | null>(null);
  /** What's in the box for pasting bios, or null while it's closed */
  const [pasted, setPasted] = useState<string | null>(null);
  const [pasteError, setPasteError] = useState<string | null>(null);
  /** Shown with the import's other messages, which are far above the save button on a full page */
  const [importError, setImportError] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [showErrors, setShowErrors] = useState(false);
  const progress = useProgressSteps();
  const request = useRef<AbortController>(null);
  // Next hides the page rather than unmounting it when the user leaves. This stops the server
  // asking the AI for bios nobody is waiting for.
  useEffect(() => () => request.current?.abort(), []);

  // Next keeps this page's state when the user navigates away, and sends the saved cast again after
  // a save, so start over from the saved bios whenever it does
  const [prevCastMembers, setPrevCastMembers] = useState(castMembers);
  if (castMembers !== prevCastMembers) {
    setPrevCastMembers(castMembers);
    setRows(createBioRows(castMembers));
    setOthers([]);
    setDecisions({});
    setPhotos([]);
    setReadBy(null);
    setPasted(null);
    setPasteError(null);
    setImportError(null);
    setSaveError(null);
    setShowErrors(false);
  }

  const changedCount =
    rows.filter(isChanged).length + others.filter(({ target }) => target.type === 'new').length;
  const isBusy = status !== 'idle';
  useWarnBeforeLeaving(changedCount > 0 || status === 'reading' || status === 'saving');

  const otherErrors = getOtherErrors(others, rows);

  /**
   * Only people being added to the cast are asked about, since bios usually go to members already
   * in it. Someone already in the cast can't be added, so they aren't asked about either.
   */
  const added = others.filter(({ key, target }) => target.type === 'new' && !otherErrors[key]);
  const addedNames = added.map(({ name }) => name);
  const { getMatches } = usePossibleMatches(
    performanceId,
    added.map(({ name }) => ({ name })),
  );
  // Nobody already in this cast is offered, since one person can only be in it once
  const peopleInCast = castMembers.map(({ personId }) => personId);
  const renderMatch = ({ key, name }: OtherBio) =>
    added.some((other) => other.key === key) && (
      <PersonMatchSuggestion
        name={name}
        matches={getMatches(name)}
        decision={getDecision(decisions, name)}
        linkedElsewhere={
          new Set([...getLinkedElsewhere(decisions, name, addedNames), ...peopleInCast])
        }
        disabled={isBusy}
        onLink={(match) => setDecisions((current) => linkPerson(current, name, match))}
        onUnlink={() => setDecisions((current) => unlinkPerson(current, name))}
        onReject={(match) => setDecisions((current) => rejectPerson(current, name, match))}
        onUnreject={(personId) =>
          setDecisions((current) => unrejectPerson(current, name, personId))
        }
      />
    );

  if (!castMembers.length) {
    return (
      <div className={styles.bioImport}>
        <Header performanceId={performanceId} performanceName={performanceName} />
        <p className={styles.intro}>
          Add the cast first, from the headshots or the cast list. Bios are matched to the cast by
          name.
        </p>
        <div className={styles.actions}>
          <ButtonLink href={`/performances/${performanceId}/cast/headshots`}>
            Import headshots
          </ButtonLink>
          <ButtonLink href={`/performances/${performanceId}/cast/edit#roles`} variant="secondary">
            Edit cast
          </ButtonLink>
        </div>
      </div>
    );
  }

  const addPhoto = async (picked: File) => {
    setImportError(null);
    setStatus('adding');
    try {
      if (!picked.type.startsWith('image/')) throw new Error('Please choose an image');
      const file = await copyToMemory(picked);
      setPhotos((current) => [...current, { key: createKey('page'), file }]);
    } catch (addError) {
      console.error('Could not add the photo:', addError);
      setImportError(addError instanceof Error ? addError.message : 'Could not add this photo');
    } finally {
      setStatus('idle');
    }
  };

  const removePhoto = (key: string) =>
    setPhotos((current) => current.filter((photo) => photo.key !== key));

  /** Replaces everything read or pasted before, including bios given to someone by hand */
  const fillIn = (bios: FoundBio[], ai?: ReadBy['ai']) => {
    const applied = applyReadBios(rows, bios, createKey('read'));
    setRows(applied.rows);
    setOthers(applied.others);
    setReadBy({ count: bios.length, ai });
  };

  // Leaves any import error showing, since canceling goes back to it and its paste button
  const openPaste = () => setPasted('');

  const closePaste = () => {
    setPasted(null);
    setPasteError(null);
  };

  const readPasted = async (text: string) => {
    setPasteError(null);
    setSaveError(null);
    setShowErrors(false);
    setStatus('pasting');
    try {
      const result = await readPastedBios(text);
      if (!result.read) {
        setPasteError(result.message);
        return;
      }
      fillIn(result.bios);
      setImportError(null);
      closePaste();
    } catch (failure) {
      console.error('Could not read the pasted bios:', failure);
      setPasteError('Something went wrong. Please try again.');
    } finally {
      setStatus('idle');
    }
  };

  const read = async () => {
    const controller = new AbortController();
    request.current = controller;
    setImportError(null);
    setSaveError(null);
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
      fillIn(result.bios, {
        seconds: (Date.now() - started) / 1000,
        model: result.model,
        isBackupModel: result.isBackupModel,
      });
    } catch (readError) {
      if (controller.signal.aborted) return;
      console.error('Could not read the bios:', readError);
      setImportError(
        readError instanceof Error ? readError.message : 'Something went wrong. Please try again.',
      );
    } finally {
      if (!controller.signal.aborted) setStatus('idle');
    }
  };

  const updateRow = (memberId: string, update: (row: BioRow) => BioRow) =>
    setRows((current) => current.map((row) => (row.memberId === memberId ? update(row) : row)));

  const retarget = (key: string, target: OtherTarget) => {
    const next = retargetOther(rows, others, key, target);
    setRows(next.rows);
    setOthers(next.others);
  };

  const save = async () => {
    setShowErrors(true);
    if (Object.keys(otherErrors).length) {
      setSaveError('Please fix the highlighted bios');
      return;
    }
    setSaveError(null);
    setStatus('saving');
    progress.start({ text: 'Saving…' });
    try {
      const result = await importBios(toImportPayload(performanceId, rows, others, decisions));
      if (!result.saved) throw new Error(result.message);
      toast({ type: 'success', title: `Saved ${countBios(changedCount)}` });
      router.push(`/performances/${performanceId}/cast/edit`);
    } catch (failure) {
      console.error('Could not save bios:', failure);
      setSaveError(failure instanceof Error ? failure.message : 'Could not save the bios');
    } finally {
      setStatus('idle');
    }
  };

  const membersById = new Map(castMembers.map((member) => [member.id, member]));
  const missing = readBy ? rows.filter(({ read }) => !read) : [];

  return (
    <div className={styles.bioImport}>
      <Header performanceId={performanceId} performanceName={performanceName} />

      <section className={styles.section}>
        <h2 className={styles.heading}>Import from photos</h2>
        <p className={styles.intro}>
          Take or choose a photo of each bio page, in page order, including any inserts. The AI
          fills in the bios below for you to check. Saving replaces the bios of the people on these
          pages, and leaves everyone else as they are.
        </p>
        {photos.length > 0 && (
          // Focusable, so it can be scrolled with the keyboard
          <ol className={styles.photos} aria-label="Bio pages, in order" tabIndex={0}>
            {photos.map(({ key, file }, i) => (
              <li key={key} className={styles.photo}>
                <PhotoPreview file={file} alt={`Page ${i + 1}`} />
                <span className={styles.pageNumber}>Page {i + 1}</span>
                <Button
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
              variant="secondary"
              disabled={isBusy}
              loading={status === 'adding'}
              onPick={addPhoto}
            />
          )}
          {photos.length > 0 && (
            <Button
              size="sm"
              variant={readBy ? 'secondary' : 'primary'}
              disabled={isBusy}
              onClick={read}
            >
              {status === 'reading'
                ? 'Reading the bios…'
                : readBy
                  ? 'Read the pages again'
                  : photos.length === 1
                    ? 'Read the bios'
                    : `Read the bios on ${photos.length} pages`}
            </Button>
          )}
          {/* With photos to read, pasting is only offered if that fails, along with the error */}
          {pasted === null && !importError && photos.length === 0 && (
            <Button size="sm" variant="ghost" disabled={isBusy} onClick={openPaste}>
              Paste bios
            </Button>
          )}
        </div>
        {/* A <div> because the steps are a list */}
        <div className={styles.status} role="status" aria-atomic={false}>
          {status === 'reading' && <ProgressSteps steps={progress.steps} />}
          {status !== 'reading' &&
            readBy &&
            (readBy.ai
              ? `Read ${countBios(readBy.count)} in ${readBy.ai.seconds.toFixed(1)}s by ${readBy.ai.model}, the ${readBy.ai.isBackupModel ? 'backup' : 'main'} model. Check them below against the photos, then save.`
              : `Filled in ${countBios(readBy.count)} from the pasted text. Check them below, then save.`)}
        </div>
        {readBy?.ai?.isBackupModel && status !== 'reading' && (
          <p className={styles.notice}>
            The main model couldn’t read these pages, so the backup model, {readBy.ai.model}, read
            these pages. It reads bios less accurately, especially italics, so check each one
            closely, or read the pages again later to try the main model.
          </p>
        )}
        {importError && (
          <div className={styles.importError}>
            <p className={styles.error} role="alert">
              {importError}
            </p>
            {pasted === null && (
              <Button size="sm" variant="secondary" disabled={isBusy} onClick={openPaste}>
                Paste bios instead
              </Button>
            )}
          </div>
        )}
        {pasted !== null && (
          <div className={styles.paste}>
            <p className={styles.hint}>
              In Claude Code, run /read-bios with the photos, then paste everything it gives you
              here, for all of the pages at once. You can check the bios before saving.
            </p>
            <Textarea
              id="pasted-bios"
              name="pasted-bios"
              label="Bios from Claude"
              value={pasted}
              onChange={setPasted}
              error={pasteError}
              rows={6}
              autoFocus
            />
            <div className={styles.actions}>
              <Button
                size="sm"
                disabled={isBusy || !pasted.trim()}
                onClick={() => readPasted(pasted)}
              >
                {status === 'pasting' ? 'Filling in…' : 'Fill in the bios'}
              </Button>
              <Button size="sm" variant="secondary" disabled={isBusy} onClick={closePaste}>
                Cancel
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className={styles.section}>
        <h2 className={styles.heading}>Cast bios</h2>
        <p className={styles.hint}>
          Words between asterisks, as in *Wicked*, are shown in italics. Saving a bio with no text
          removes it.
        </p>
        {missing.length > 0 && (
          <p className={styles.hint}>
            No bio read for {missing.map(({ nameAsBilled }) => nameAsBilled).join(', ')}.
          </p>
        )}
        <ul className={styles.bios}>
          {rows.map((row) => (
            <BioEditor
              key={row.memberId}
              row={row}
              isPasted={!!readBy && !readBy.ai}
              disabled={isBusy}
              onChange={(text) => updateRow(row.memberId, (current) => ({ ...current, text }))}
              onRestore={() => updateRow(row.memberId, restoreSaved)}
            />
          ))}
        </ul>
      </section>

      {others.length > 0 && (
        <section className={styles.section}>
          <h2 className={styles.heading}>Not in the cast ({others.length})</h2>
          <p className={styles.intro}>
            These names don’t match anyone in the cast. They’re usually the creative team, and are
            left out. If one is a cast member whose name was read differently, choose them, or add
            someone who belongs in the cast.
          </p>
          <ul className={styles.bios}>
            {others.map((other) => (
              <OtherBioEditor
                key={other.key}
                other={other}
                castMembers={castMembers}
                givenTo={
                  other.target.type === 'member'
                    ? membersById.get(other.target.memberId)
                    : undefined
                }
                error={showErrors ? otherErrors[other.key] : undefined}
                match={renderMatch(other)}
                onRetarget={(target) => retarget(other.key, target)}
                onChange={(bio) =>
                  setOthers((current) =>
                    current.map((item) => (item.key === other.key ? { ...item, bio } : item)),
                  )
                }
              />
            ))}
          </ul>
        </section>
      )}

      {saveError && (
        <p className={styles.error} role="alert">
          {saveError}
        </p>
      )}
      <div className={styles.formActions}>
        <Button
          variant="secondary"
          disabled={isBusy}
          onClick={() => router.push(`/performances/${performanceId}`)}
        >
          {changedCount ? 'Cancel' : 'Done'}
        </Button>
        <Button disabled={isBusy || !changedCount} onClick={save}>
          {status === 'saving'
            ? 'Saving…'
            : changedCount
              ? `Save ${countBios(changedCount)}`
              : 'No changes'}
        </Button>
      </div>
    </div>
  );
}

function Header({
  performanceId,
  performanceName,
}: {
  performanceId: string;
  performanceName: string;
}) {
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

interface BioEditorProps {
  row: BioRow;
  /** Whether bios that were read came from pasted text rather than a photo */
  isPasted: boolean;
  disabled: boolean;
  onChange: (text: string) => void;
  onRestore: () => void;
}

/** One cast member's bio, beside a preview of how it's shown */
function BioEditor({ row, isPasted, disabled, onChange, onRestore }: BioEditorProps) {
  const { memberId, nameAsBilled, saved, text, read } = row;
  const changed = isChanged(row);
  const removes = changed && !!saved.trim() && !text.trim();

  return (
    <li className={styles.bio}>
      <div className={styles.bioHeader}>
        <span className={styles.name}>{nameAsBilled}</span>
        {read?.role && <span className={styles.role}>{read.role}</span>}
        {read && read.name !== nameAsBilled && (
          <span className={styles.role}>Read as “{read.name}”</span>
        )}
        {read && <Badge>{isPasted ? 'Pasted' : 'From the photo'}</Badge>}
        {changed && (
          <Badge variant="warning">
            {removes ? 'Removes saved bio' : saved.trim() ? 'Replaces saved bio' : 'New bio'}
          </Badge>
        )}
        {(read || changed) && (
          <Button
            variant="ghost"
            size="sm"
            className={styles.toggle}
            disabled={disabled}
            onClick={onRestore}
          >
            {saved.trim() ? 'Keep saved bio' : 'Leave out'}
          </Button>
        )}
      </div>
      <div className={styles.editor}>
        <Textarea
          id={`${memberId}-bio`}
          name={`${memberId}-bio`}
          label={`Bio for ${nameAsBilled}`}
          value={text}
          onChange={onChange}
          rows={6}
        />
        {/* Hidden from screen readers, which read the same text in the box */}
        <div className={styles.previewPane} aria-hidden>
          <span className={styles.previewLabel}>Preview</span>
          {text.trim() ? (
            <BioText text={text.trim()} className={styles.bioText} />
          ) : (
            <p className={styles.hint}>{removes ? 'This bio will be removed.' : 'No bio.'}</p>
          )}
        </div>
      </div>
    </li>
  );
}

interface OtherBioEditorProps {
  other: OtherBio;
  castMembers: PerformanceCastMember[];
  /** The member this bio was given to, whose row above holds it now */
  givenTo: PerformanceCastMember | undefined;
  error?: string;
  /** Asks whether someone being added is someone from another show */
  match?: ReactNode;
  onRetarget: (target: OtherTarget) => void;
  onChange: (bio: string) => void;
}

/** A bio for someone who isn't in the cast, left out unless the user places it */
function OtherBioEditor({
  other,
  castMembers,
  givenTo,
  error,
  match,
  onRetarget,
  onChange,
}: OtherBioEditorProps) {
  const { key, name, role, bio, target } = other;
  const value = target.type === 'member' ? target.memberId : target.type;

  return (
    <li className={styles.bio}>
      <div className={styles.bioHeader}>
        <span className={styles.name}>{name}</span>
        {role && <span className={styles.role}>{role}</span>}
      </div>
      <SelectMenu
        id={`${key}-target`}
        name={`${key}-target`}
        label="Save this bio"
        inline
        value={value}
        onChange={(chosen) =>
          onRetarget(
            chosen === 'none' || chosen === 'new'
              ? { type: chosen }
              : { type: 'member', memberId: chosen },
          )
        }
      >
        <option value="none">No, leave it out</option>
        <option value="new">Add {name} to the cast</option>
        <optgroup label="For a cast member">
          {castMembers.map(({ id, nameAsBilled }) => (
            <option key={id} value={id}>
              {nameAsBilled}
            </option>
          ))}
        </optgroup>
      </SelectMenu>
      {target.type === 'none' && (
        <Disclosure label="Bio">
          <BioText text={bio} className={styles.bioText} />
        </Disclosure>
      )}
      {target.type === 'member' && (
        <p className={styles.hint}>
          {givenTo
            ? `Now in ${givenTo.nameAsBilled}’s bio above.`
            : 'Now in a cast member’s bio above.'}
        </p>
      )}
      {match}
      {target.type === 'new' && (
        <div className={styles.editor}>
          <Textarea
            id={`${key}-bio`}
            name={`${key}-bio`}
            label={`Bio for ${name}`}
            value={bio}
            onChange={onChange}
            error={error}
            rows={6}
          />
          <div className={styles.previewPane} aria-hidden>
            <span className={styles.previewLabel}>Preview</span>
            <BioText text={bio.trim()} className={styles.bioText} />
          </div>
        </div>
      )}
    </li>
  );
}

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
