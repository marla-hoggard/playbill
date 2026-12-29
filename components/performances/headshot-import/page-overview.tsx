'use client';

import {
  type CSSProperties,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from 'react';
import { clsx } from 'clsx';
import {
  Trash2 as TrashIcon,
  ZoomIn as ZoomInIcon,
  ZoomOut as ZoomOutIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button/button';
import { getOutline } from '@/lib/crop-image';
import type { PerformanceCastMember } from '@/types/performance';
import NameField from './name-field';
import type { ReviewHeadshot } from './review-headshot';
import styles from './headshot-import.module.css';

/** How long the pointer rests on a name before the page scrolls, so passing over names doesn't move it */
const HOVER_DELAY_MS = 150;
/** Room for the name printed under a headshot, as a share of the headshot's height */
const CAPTION_SHARE = 0.35;

interface PageOverviewProps {
  page: File;
  headshots: ReviewHeadshot[];
  castMembers: PerformanceCastMember[];
  /** By headshot key. Only passed once the user has tried to move on. */
  nameErrors: Record<string, string>;
  disabled: boolean;
  /** What to show under a headshot's name about people from other shows it may be */
  renderMatch: (headshot: ReviewHeadshot) => ReactNode;
  onRename: (key: string, name: string) => void;
  onRemove: (key: string) => void;
}

/**
 * The whole page with every headshot's outline numbered on it, beside the names in the same order,
 * to check at a glance that the AI found every headshot, in order, with the right name.
 *
 * With room for both, the image is as large as fits on the screen, and the names scroll beside it.
 * Zooming in makes the image larger still, scrolling to each headshot as its name is hovered or focused.
 */
export default function PageOverview({
  page,
  headshots,
  castMembers,
  nameErrors,
  disabled,
  renderMatch,
  onRename,
  onRemove,
}: PageOverviewProps) {
  const id = useId();
  // The headshot whose name is being looked at or edited, outlined more strongly on the page
  const [highlighted, setHighlighted] = useState<string | null>(null);
  const [isZoomed, setIsZoomed] = useState(false);
  /** The photo's width over its height, which CSS needs to fit it to the screen's height */
  const [pageRatio, setPageRatio] = useState(3 / 4);
  const pageView = useRef<HTMLDivElement>(null);

  const hoverTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  /** When zoomed in, brings a headshot to the middle of the page's view, unless it's in view already */
  const showHeadshot = ({ shape }: ReviewHeadshot) => {
    const view = pageView.current;
    if (!view || !isZoomed) return;
    const xs = shape.corners.map(({ x }) => x * view.scrollWidth);
    const ys = shape.corners.map(({ y }) => y * view.scrollHeight);
    const [left, right, top] = [
      Math.min(...xs),
      Math.max(...xs),
      Math.min(...ys),
    ];
    // With the name printed under it, which is what's being checked
    const bottom = Math.max(...ys) + (Math.max(...ys) - top) * CAPTION_SHARE;
    const isInView =
      left >= view.scrollLeft &&
      right <= view.scrollLeft + view.clientWidth &&
      top >= view.scrollTop &&
      bottom <= view.scrollTop + view.clientHeight;
    if (isInView) return;
    view.scrollTo({
      left: (left + right - view.clientWidth) / 2,
      top: (top + bottom - view.clientHeight) / 2,
      behavior: 'smooth',
    });
  };

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        size="sm"
        className={styles.zoom}
        onClick={() => setIsZoomed(!isZoomed)}
      >
        {isZoomed ? (
          <ZoomOutIcon size={16} aria-hidden />
        ) : (
          <ZoomInIcon size={16} aria-hidden />
        )}{' '}
        {isZoomed ? 'Show the whole page' : 'Zoom in'}
      </Button>
      <div
        className={clsx(styles.overview, isZoomed && styles.zoomed)}
        style={{ '--page-ratio': pageRatio } as CSSProperties}
      >
        {/* Focusable when it scrolls, so it can be scrolled with the keyboard */}
        <div
          ref={pageView}
          className={styles.pageView}
          role="group"
          aria-label="Playbill page"
          tabIndex={isZoomed ? 0 : undefined}
        >
          <div className={styles.page}>
            <PagePhoto page={page} onRatio={setPageRatio} />
            <svg
              className={styles.outlines}
              viewBox="0 0 1 1"
              preserveAspectRatio="none"
              aria-hidden
            >
              {headshots.map(({ key, shape }) => (
                <polygon
                  key={key}
                  className={clsx(highlighted === key && styles.highlighted)}
                  points={getOutline(shape)
                    .map(({ x, y }) => `${x},${y}`)
                    .join(' ')}
                />
              ))}
            </svg>
            {headshots.map(({ key, shape }, i) => (
              <span
                key={key}
                className={clsx(
                  styles.number,
                  highlighted === key && styles.highlighted,
                )}
                style={{
                  left: `${shape.corners[0].x * 100}%`,
                  top: `${shape.corners[0].y * 100}%`,
                }}
                aria-hidden
              >
                {i + 1}
              </span>
            ))}
          </div>
        </div>

        <ol className={styles.names}>
          {headshots.map((headshot, i) => (
            <li
              key={headshot.key}
              className={styles.nameRow}
              onPointerEnter={() => {
                setHighlighted(headshot.key);
                clearTimeout(hoverTimer.current);
                hoverTimer.current = setTimeout(
                  () => showHeadshot(headshot),
                  HOVER_DELAY_MS,
                );
              }}
              onPointerLeave={() => {
                setHighlighted(null);
                clearTimeout(hoverTimer.current);
              }}
              onFocus={() => {
                setHighlighted(headshot.key);
                showHeadshot(headshot);
              }}
              onBlur={() => setHighlighted(null)}
            >
              <NameField
                id={`${id}-${headshot.key}`}
                name={`headshot-${i}`}
                label={`Headshot ${i + 1}`}
                value={headshot.name}
                castMembers={castMembers}
                error={nameErrors[headshot.key]}
                onChange={(name) => onRename(headshot.key, name)}
              >
                {renderMatch(headshot)}
              </NameField>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={disabled}
                aria-label={`Remove ${headshot.name || `headshot ${i + 1}`}`}
                onClick={() => onRemove(headshot.key)}
              >
                <TrashIcon size={16} aria-hidden />
              </Button>
            </li>
          ))}
        </ol>
      </div>
    </>
  );
}

function PagePhoto({
  page,
  onRatio,
}: {
  page: File;
  onRatio: (ratio: number) => void;
}) {
  // Sets `src` here rather than in JSX so each object URL is revoked along with its <img>
  const showPage = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(page);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [page],
  );

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local file has nothing to optimize
    <img
      ref={showPage}
      className={styles.pagePhoto}
      alt="The playbill page, with each headshot outlined"
      onLoad={({ currentTarget: { naturalWidth, naturalHeight } }) => {
        if (naturalWidth && naturalHeight)
          onRatio(naturalWidth / naturalHeight);
      }}
    />
  );
}
