'use client';

import { type ReactNode, useId, useState } from 'react';
import { Crop as CropIcon, Trash2 as TrashIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import type { PerformanceCastMember } from '@/types/performance';
import { type CropView, CropViewToggle, EdgesPreview, LocalImage } from './crop-view';
import NameField from './name-field';
import type { ReviewHeadshot } from './review-headshot';
import styles from './headshot-import.module.css';

interface CropReviewProps {
  headshots: ReviewHeadshot[];
  castMembers: PerformanceCastMember[];
  /** By headshot key. Only passed once the user has tried to move on. */
  nameErrors: Record<string, string>;
  disabled: boolean;
  /** What to show under a headshot's name about people from other shows it may be */
  renderMatch: (headshot: ReviewHeadshot) => ReactNode;
  onRename: (key: string, name: string) => void;
  onAdjust: (key: string) => void;
  onRemove: (key: string) => void;
}

/** Each headshot straightened and cropped, to adjust any that need it */
export default function CropReview({
  headshots,
  castMembers,
  nameErrors,
  disabled,
  renderMatch,
  onRename,
  onAdjust,
  onRemove,
}: CropReviewProps) {
  const id = useId();
  // Crop edges by default: finished headshots are trimmed inside the printed photo, so they look
  // fine even when an outline is well off the photo's edges
  const [view, setView] = useState<CropView>('edges');

  return (
    <>
      <CropViewToggle
        name="crop-view"
        value={view}
        onChange={setView}
        edgesHint="The frame marks what will be saved. Check that it sits just inside each photo’s edges."
      />
      <ul className={styles.grid}>
        {headshots.map((headshot, i) => {
          const { key, name, image, context } = headshot;
          const label = name || `headshot ${i + 1}`;
          const shown = view === 'edges' ? context : image;
          return (
            <li key={key} className={styles.tile}>
              {/* The whole preview opens the cropper, since adjusting is all there is to do with it */}
              <Button
                type="button"
                variant="ghost"
                className={styles.previewButton}
                disabled={disabled}
                aria-label={`Adjust ${label}`}
                onClick={() => onAdjust(key)}
              >
                {shown ? (
                  view === 'edges' ? (
                    <EdgesPreview context={shown} />
                  ) : (
                    <LocalImage image={shown} className={styles.preview} />
                  )
                ) : (
                  <span className={styles.noPreview}>Needs adjusting</span>
                )}
              </Button>
              <NameField
                id={`${id}-${key}`}
                name={`crop-${i}`}
                label={`Headshot ${i + 1}`}
                value={name}
                castMembers={castMembers}
                error={nameErrors[key]}
                onChange={(newName) => onRename(key, newName)}
              >
                {renderMatch(headshot)}
              </NameField>
              <div className={styles.tileActions}>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={disabled}
                  onClick={() => onAdjust(key)}
                >
                  <CropIcon size={16} aria-hidden /> Adjust
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={disabled}
                  aria-label={`Remove ${label}`}
                  onClick={() => onRemove(key)}
                >
                  <TrashIcon size={16} aria-hidden />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
    </>
  );
}
