'use client';

import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2 as LoaderIcon } from 'lucide-react';
import { importHeadshots, savePersonMatch } from '@/actions/cast';
import {
  getDecision,
  getOpenMatches,
  type MatchDecisions,
  rejectPerson,
} from '@/components/performances/person-match/match-decisions';
import MatchCheck from '@/components/performances/person-match/match-check';
import PersonMatchSuggestion from '@/components/performances/person-match/person-match';
import { usePossibleMatches } from '@/components/performances/person-match/use-possible-matches';
import Button from '@/components/ui/Button/button';
import Headshot from '@/components/ui/Headshot/headshot';
import { useToast } from '@/components/ui/Toast/toast';
import imageLoader from '@/lib/image-loader';
import { uploadImage } from '@/lib/upload-image';
import type { HeadshotSource } from '@/types/image';
import type { PerformanceCastMember } from '@/types/performance';
import { type CropView, CropViewToggle, EdgesPreview } from './crop-view';
import HeadshotCropper, { renderContexts } from './headshot-cropper';
import styles from './headshot-import.module.css';

/** The largest a page photo is uploaded, so it's fetched at full detail */
const PAGE_FETCH_WIDTH = 4096;

interface SavedHeadshotsProps {
  performanceId: string;
  performanceName: string;
  castMembers: PerformanceCastMember[];
}

type CroppableMember = PerformanceCastMember & {
  headshotUrl: string;
  headshotSource: HeadshotSource;
};

/** The member being adjusted, and the photo of the page their headshot was cropped from */
interface Adjusting {
  member: CroppableMember;
  page: File;
}

/**
 * The cast's headshots that were cropped from a page photo here, each of which can be cropped
 * again from that photo: to fix one the AI didn't get quite right, after accepting the rest.
 */
export default function SavedHeadshots({
  performanceId,
  performanceName,
  castMembers,
}: SavedHeadshotsProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [adjusting, setAdjusting] = useState<Adjusting | null>(null);
  const [loadingId, setLoadingId] = useState<string | null>(null);
  const [edgesError, setEdgesError] = useState<string | null>(null);
  /** Shown on the member's own tile, since the top of the section may be scrolled out of view */
  const [memberError, setMemberError] = useState<{
    id: string;
    message: string;
  } | null>(null);
  // Several headshots usually come from one page, so each is downloaded once
  const pages = useRef(new Map<string, File>());
  // As saved by default, since these were already checked once before saving
  const [view, setView] = useState<CropView>('finished');
  // By headshot URL, which changes with every re-crop, so an adjusted headshot is drawn again.
  // Null if the outline can't be cropped.
  const [contexts, setContexts] = useState(new Map<string, File | null>());

  const croppable = castMembers.filter(
    (member): member is CroppableMember =>
      !!member.headshotUrl && !!member.headshotSource,
  );

  /**
   * How many times the user asked to check these members for people from other shows. Never done
   * on its own, since a saved cast was likely checked when it was added.
   */
  const [matchChecks, setMatchChecks] = useState(0);
  /** Whether those checks show people already marked "Not them" again, to catch a mistake */
  const [includeRejected, setIncludeRejected] = useState(false);
  /** The people each member was marked as different from here since the last check, already saved */
  const [decisions, setDecisions] = useState<MatchDecisions>({});
  const [answeringId, setAnsweringId] = useState<string | null>(null);
  const { getMatches, isChecking } = usePossibleMatches(
    performanceId,
    matchChecks
      ? croppable.map(({ nameAsBilled, personId }) => ({
          name: nameAsBilled,
          personId,
        }))
      : [],
    { version: matchChecks, includeRejected },
  );
  // Nobody already in this cast is offered, since one person can only be in it once
  const peopleInCast = new Set(castMembers.map(({ personId }) => personId));
  const getMatchProps = ({ nameAsBilled, personId }: CroppableMember) => ({
    matches: getMatches(nameAsBilled, personId),
    decision: getDecision(decisions, nameAsBilled),
    linkedElsewhere: peopleInCast,
  });
  const openMatchCount = croppable.filter((member) => {
    const { matches, decision, linkedElsewhere } = getMatchProps(member);
    return getOpenMatches(matches, decision, linkedElsewhere).length > 0;
  }).length;

  /** Saves an answer right away, since there's no form here to save it with. True if it saved. */
  const saveAnswer = async (
    member: CroppableMember,
    answer: { personId: string } | { rejectedPersonIds: string[] },
  ): Promise<boolean> => {
    setMemberError(null);
    setAnsweringId(member.id);
    try {
      const result = await savePersonMatch({
        performanceId,
        members: [
          {
            nameAsBilled: member.nameAsBilled,
            castMemberId: member.id,
            ...answer,
          },
        ],
      });
      if (!result.saved) {
        setMemberError({ id: member.id, message: result.message });
        return false;
      }
      router.refresh();
      return true;
    } catch (saveError) {
      console.error('Could not save the answer:', saveError);
      setMemberError({
        id: member.id,
        message:
          'Couldn’t save that answer. Check your connection and try again.',
      });
      return false;
    } finally {
      setAnsweringId(null);
    }
  };

  const loadPage = async (pageUrl: string): Promise<File> => {
    const saved = pages.current.get(pageUrl);
    if (saved) return saved;
    // Through the loader so the browser gets a format it can read, whatever was uploaded
    const response = await fetch(
      imageLoader({ src: pageUrl, width: PAGE_FETCH_WIDTH, quality: 95 }),
    );
    if (!response.ok)
      throw new Error(`Could not load the page photo (${response.status})`);
    const blob = await response.blob();
    const page = new File([blob], 'page', { type: blob.type });
    pages.current.set(pageUrl, page);
    return page;
  };

  /** The headshots still to draw for the edges view, drawn, or null if there are none */
  const drawMissingEdges = useEffectEvent(() => {
    const missing = croppable.filter(
      (member) => !contexts.has(member.headshotUrl),
    );
    return missing.length ? drawEdges(missing, loadPage) : null;
  });
  // Changes when a headshot is added or re-cropped, so those are drawn too
  const headshotUrls = croppable.map((member) => member.headshotUrl).join(' ');
  // Only drawn once the edges are asked for, since it means downloading each page photo
  useEffect(() => {
    if (view !== 'edges') return;
    const drawing = drawMissingEdges();
    if (!drawing) return;
    let cancelled = false;
    drawing.then(
      (drawn) => {
        if (!cancelled)
          setContexts((current) => new Map([...current, ...drawn]));
      },
      (loadError: unknown) => {
        console.error('Could not show the crop edges:', loadError);
        if (cancelled) return;
        setEdgesError(
          'Couldn’t load the page photo to show the crop edges. Try again later.',
        );
        setView('finished');
      },
    );
    return () => {
      cancelled = true;
    };
  }, [view, headshotUrls]);

  if (!croppable.length) return null;
  const isLoadingEdges =
    view === 'edges' &&
    croppable.some((member) => !contexts.has(member.headshotUrl));

  const startAdjusting = async (member: CroppableMember) => {
    setMemberError(null);
    setLoadingId(member.id);
    try {
      setAdjusting({
        member,
        page: await loadPage(member.headshotSource.pageUrl),
      });
    } catch (loadError) {
      console.error('Could not load the page photo:', loadError);
      setMemberError({
        id: member.id,
        message:
          'Couldn’t load the page photo. Check your connection and try again.',
      });
    } finally {
      setLoadingId(null);
    }
  };

  return (
    <section className={styles.section}>
      <h2 className={styles.heading}>Saved headshots</h2>
      <p className={styles.intro}>
        These were cropped from a photo of a page. Adjust any that need it.
      </p>
      <MatchCheck
        checks={matchChecks}
        isChecking={isChecking}
        openCount={openMatchCount}
        includeRejected={includeRejected}
        disabled={!!answeringId}
        // A fresh check gets the saved answers from the server, including any to show again
        onCheck={() => {
          setDecisions({});
          setMatchChecks((count) => count + 1);
        }}
        onIncludeRejectedChange={(include) => {
          setDecisions({});
          setIncludeRejected(include);
        }}
      />
      {edgesError && (
        <p className={styles.error} role="alert">
          {edgesError}
        </p>
      )}
      <CropViewToggle
        name="saved-crop-view"
        value={view}
        onChange={(newView) => {
          setEdgesError(null);
          setView(newView);
        }}
        edgesHint={
          isLoadingEdges
            ? 'Loading the page photo…'
            : 'The frame marks what was saved. Check that it sits just inside each photo’s edges.'
        }
      />
      <ul className={styles.grid}>
        {croppable.map((member) => (
          <li key={member.id} className={styles.tile}>
            {/* The whole headshot is the button that opens the cropper */}
            <Button
              variant="ghost"
              className={styles.previewButton}
              disabled={!!loadingId}
              aria-label={`Adjust ${member.nameAsBilled}`}
              aria-busy={loadingId === member.id}
              onClick={() => startAdjusting(member)}
            >
              {view === 'finished' ? (
                <Headshot
                  name={member.nameAsBilled}
                  alt=""
                  imageUrl={member.headshotUrl}
                  size="lg"
                />
              ) : (
                <SavedEdges context={contexts.get(member.headshotUrl)} />
              )}
              {loadingId === member.id && (
                <LoaderIcon
                  className={styles.previewSpinner}
                  size={32}
                  aria-hidden
                />
              )}
            </Button>
            <span className={styles.savedName}>{member.nameAsBilled}</span>
            <PersonMatchSuggestion
              name={member.nameAsBilled}
              {...getMatchProps(member)}
              ownHeadshot={
                <Headshot
                  name={member.nameAsBilled}
                  alt=""
                  imageUrl={member.headshotUrl}
                  size="lg"
                />
              }
              disabled={!!answeringId || !!loadingId}
              fullWidth
              error={memberError?.id === member.id ? memberError.message : null}
              linkNote="Here, “Same person” is saved right away, putting all of their shows under one performer."
              onLink={async (match) => {
                if (await saveAnswer(member, { personId: match.personId })) {
                  toast({
                    type: 'success',
                    title: `Linked ${member.nameAsBilled} to their other shows`,
                  });
                }
              }}
              onReject={async (match) => {
                if (
                  await saveAnswer(member, {
                    rejectedPersonIds: [match.personId],
                  })
                ) {
                  setDecisions((current) =>
                    rejectPerson(current, member.nameAsBilled, match),
                  );
                }
              }}
            />
            {memberError?.id === member.id && (
              <p className={styles.error} role="alert">
                {memberError.message}
              </p>
            )}
          </li>
        ))}
      </ul>

      {adjusting && (
        <HeadshotCropper
          page={adjusting.page}
          shape={adjusting.member.headshotSource.shape}
          title={`Adjust ${adjusting.member.nameAsBilled}`}
          onCrop={async (shape, { image }) => {
            const { member } = adjusting;
            const headshotUrl = await uploadImage(image, {
              kind: 'headshot',
              labels: {
                show: performanceName,
                originalFilename: member.nameAsBilled,
              },
              replaceHeadshotOf: member.id,
            });
            const result = await importHeadshots({
              performanceId,
              members: [
                {
                  nameAsBilled: member.nameAsBilled,
                  castMemberId: member.id,
                  headshotUrl,
                  headshotSource: { ...member.headshotSource, shape },
                },
              ],
            });
            if (!result.saved) throw new Error(result.message);
            setAdjusting(null);
            toast({
              type: 'success',
              title: `Updated ${member.nameAsBilled}’s headshot`,
            });
            router.refresh();
          }}
          onCancel={() => setAdjusting(null)}
          onUnreadable={() => {
            setAdjusting(null);
            setMemberError({
              id: adjusting.member.id,
              message: 'This browser can’t show the page photo to adjust it.',
            });
          }}
        />
      )}
    </section>
  );
}

function SavedEdges({ context }: { context: File | null | undefined }) {
  if (context) return <EdgesPreview context={context} />;
  return (
    <span className={styles.noPreview}>
      {context === null ? 'Can’t show this crop' : 'Loading…'}
    </span>
  );
}

/** Each headshot with some of its page around it, by headshot URL, downloading each page once */
async function drawEdges(
  members: CroppableMember[],
  loadPage: (pageUrl: string) => Promise<File>,
): Promise<Map<string, File | null>> {
  const drawn = new Map<string, File | null>();
  for (const pageUrl of new Set(
    members.map((member) => member.headshotSource.pageUrl),
  )) {
    const fromPage = members.filter(
      (member) => member.headshotSource.pageUrl === pageUrl,
    );
    const images = await renderContexts(
      await loadPage(pageUrl),
      fromPage.map((member) => member.headshotSource.shape),
    );
    fromPage.forEach((member, i) => drawn.set(member.headshotUrl, images[i]));
  }
  return drawn;
}
