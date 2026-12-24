'use client';

import { type ReactNode, useCallback, useId, useState } from 'react';
import { clsx } from 'clsx';
import { Trash2 as TrashIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import { getOutline } from '@/lib/crop-image';
import type { PerformanceCastMember } from '@/types/performance';
import NameField from './name-field';
import type { ReviewHeadshot } from './review-headshot';
import styles from './headshot-import.module.css';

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

  return (
    <div className={styles.overview}>
      <div className={styles.page}>
        <PagePhoto page={page} />
        <svg className={styles.outlines} viewBox="0 0 1 1" preserveAspectRatio="none" aria-hidden>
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
            className={clsx(styles.number, highlighted === key && styles.highlighted)}
            style={{ left: `${shape.corners[0].x * 100}%`, top: `${shape.corners[0].y * 100}%` }}
            aria-hidden
          >
            {i + 1}
          </span>
        ))}
      </div>

      <ol className={styles.names}>
        {headshots.map((headshot, i) => (
            <li
              key={headshot.key}
              className={styles.nameRow}
              onPointerEnter={() => setHighlighted(headshot.key)}
              onPointerLeave={() => setHighlighted(null)}
              onFocus={() => setHighlighted(headshot.key)}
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
  );
}

function PagePhoto({ page }: { page: File }) {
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
    <img ref={showPage} className={styles.pagePhoto} alt="The playbill page, with each headshot outlined" />
  );
}
