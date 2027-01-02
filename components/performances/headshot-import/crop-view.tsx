'use client';

import { useCallback } from 'react';
import RadioGroup from '@/components/ui/RadioGroup/radio-group';
import { getMarginFrame } from '@/lib/crop-image';
import { CONTEXT_MARGIN } from './headshot-cropper';
import styles from './headshot-import.module.css';

/** Headshots shown with the page around them and a frame at the crop's edges, or as saved */
export type CropView = 'edges' | 'finished';

const VIEW_OPTIONS = [
  { label: 'Crop edges', value: 'edges' },
  { label: 'Finished headshots', value: 'finished' },
] as const satisfies readonly { label: string; value: CropView }[];

/** Where the crop sits within its context image, the same for every shape */
const FRAME = getMarginFrame(CONTEXT_MARGIN);

interface CropViewToggleProps {
  /** Unique on the page, for the radio inputs */
  name: string;
  value: CropView;
  onChange: (view: CropView) => void;
  /** Shown under the toggle in the edges view, to say what the frame means */
  edgesHint: string;
}

export function CropViewToggle({ name, value, onChange, edgesHint }: CropViewToggleProps) {
  return (
    <>
      <RadioGroup
        name={name}
        label="Show"
        options={VIEW_OPTIONS}
        value={value}
        onChange={onChange}
      />
      {value === 'edges' && <p className={styles.intro}>{edgesHint}</p>}
    </>
  );
}

/** The headshot with some of the page around it, the crop framed and everything else dimmed */
export function EdgesPreview({ context }: { context: File }) {
  return (
    <span className={styles.context}>
      <LocalImage image={context} className={styles.contextImage} />
      <span
        className={styles.frame}
        style={{
          left: `${FRAME.left * 100}%`,
          top: `${FRAME.top * 100}%`,
          width: `${FRAME.width * 100}%`,
          height: `${FRAME.height * 100}%`,
        }}
      />
    </span>
  );
}

export function LocalImage({ image, className }: { image: File; className: string }) {
  // Sets `src` here rather than in JSX so each object URL is revoked along with its <img>
  const showImage = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(image);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [image],
  );

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local file has nothing to optimize
    <img ref={showImage} className={className} alt="" />
  );
}
