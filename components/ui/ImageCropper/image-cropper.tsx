'use client';

import { useDeferredValue, useId, useRef, useState } from 'react';
import { clsx } from 'clsx';
import Modal from '@/components/ui/Modal/modal';
import Button from '@/components/ui/Button/button';
import Slider from '@/components/ui/Slider/slider';
import {
  adjustShape,
  type CropShape,
  type CropTarget,
  getOutline,
  getTargetPoint,
  isShapeValid,
  MAX_ROTATION,
  type Point,
} from '@/lib/crop-image';
import CropPreview from './crop-preview';
import styles from './image-cropper.module.css';

const WHOLE: CropTarget = { type: 'whole' };

// Corners come last, so they're on top where handles overlap on a small shape
const HANDLES = [
  { label: 'Top curve, left', target: { type: 'curve', side: 0, index: 0 } },
  { label: 'Top curve, right', target: { type: 'curve', side: 0, index: 1 } },
  { label: 'Right curve', target: { type: 'curve', side: 1, index: 0 } },
  { label: 'Bottom curve, left', target: { type: 'curve', side: 2, index: 0 } },
  { label: 'Bottom curve, right', target: { type: 'curve', side: 2, index: 1 } },
  { label: 'Left curve', target: { type: 'curve', side: 3, index: 0 } },
  { label: 'Top left corner', target: { type: 'corner', index: 0 } },
  { label: 'Top right corner', target: { type: 'corner', index: 1 } },
  { label: 'Bottom right corner', target: { type: 'corner', index: 2 } },
  { label: 'Bottom left corner', target: { type: 'corner', index: 3 } },
] as const;

// As fractions of the image
const KEY_STEP = 0.005;
const LARGE_KEY_STEP = 0.03;
const KEY_DIRECTIONS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
};

// Keep in sync with .magnifier
const MAGNIFIER_SIZE_PX = 112;
const MAGNIFIER_ZOOM = 3;

interface Drag {
  target: CropTarget;
  /** Where the pointer and the shape were when the drag began */
  pointerStart: Point;
  shapeStart: CropShape;
  /** The displayed size of the image in pixels */
  width: number;
  height: number;
}

const toPercent = (fraction: number) => `${fraction * 100}%`;

interface ImageCropperProps {
  photo: File;
  /** An object URL for `photo` */
  imageUrl: string;
  initialShape: CropShape;
  onCrop: (shape: CropShape) => Promise<void>;
  /** Keep the whole photo. Without it, there's no button to */
  onSkip?: () => void;
  onCancel: () => void;
  /** The browser can't display this image, so it can't be cropped here */
  onUnreadable: () => void;
  title?: string;
}

/**
 * A dialog for outlining something in a photo, such as a page, to crop and flatten into a
 * rectangle, with a live preview that can be turned. Corners move independently, for a photo taken
 * at an angle. Curve points bend the sides, for a page that doesn't lie flat.
 *
 * Wide screens show the outline and the preview together. Small ones switch between them.
 */
export default function ImageCropper({
  photo,
  imageUrl,
  initialShape,
  onCrop,
  onSkip,
  onCancel,
  onUnreadable,
  title = 'Crop photo',
}: ImageCropperProps) {
  const titleId = useId();
  const imageRef = useRef<HTMLImageElement>(null);
  const [shape, setShape] = useState(initialShape);
  // Lets the outline keep up with the pointer when the preview can't
  const previewShape = useDeferredValue(shape);
  // Only matters on small screens
  const [view, setView] = useState<'outline' | 'preview'>('outline');
  const [drag, setDrag] = useState<Drag | null>(null);
  const [isCropping, setIsCropping] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const updateShape = (next: CropShape) => {
    if (isShapeValid(next)) setShape(next);
  };

  const handlePointerDown = (
    event: React.PointerEvent<HTMLButtonElement>,
    target: CropTarget,
  ) => {
    // Only the first finger drags. Checking `drag` instead would ignore a drag that starts right
    // after another, before the state has updated.
    if (!imageRef.current || isCropping || !event.isPrimary) return;
    // Keeps the drag going when the pointer leaves the handle
    event.currentTarget.setPointerCapture(event.pointerId);
    const { width, height } = imageRef.current.getBoundingClientRect();
    setDrag({
      target,
      pointerStart: { x: event.clientX, y: event.clientY },
      shapeStart: shape,
      width,
      height,
    });
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (!drag || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    // Moves by the distance dragged, so the handle doesn't jump to the pointer
    const distance = {
      x: (event.clientX - drag.pointerStart.x) / drag.width,
      y: (event.clientY - drag.pointerStart.y) / drag.height,
    };
    updateShape(adjustShape(drag.shapeStart, drag.target, distance, drag));
  };

  const handleKeyDown = (event: React.KeyboardEvent, target: CropTarget) => {
    const direction = KEY_DIRECTIONS[event.key];
    if (!direction || !imageRef.current || isCropping) return;
    event.preventDefault();
    const step = event.shiftKey ? LARGE_KEY_STEP : KEY_STEP;
    const distance = { x: direction.x * step, y: direction.y * step };
    updateShape(
      adjustShape(
        shape,
        target,
        distance,
        imageRef.current.getBoundingClientRect(),
      ),
    );
  };

  const handleCrop = async () => {
    setError(null);
    setIsCropping(true);
    try {
      await onCrop(shape);
    } catch (cropError) {
      console.error('Could not crop image:', cropError);
      setError('Could not crop the photo. Please try again.');
      setIsCropping(false);
    }
  };

  const outline = getOutline(shape);
  const outlinePoints = outline.map(({ x, y }) => `${x},${y}`).join(' ');

  return (
    <Modal isOpen onClose={() => !isCropping && onCancel()} size="xl">
      <div className={styles.cropper} role="group" aria-labelledby={titleId}>
        <header className={styles.header}>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <div className={styles.views}>
            <Button
              type="button"
              size="sm"
              variant={view === 'outline' ? 'primary' : 'secondary'}
              aria-pressed={view === 'outline'}
              onClick={() => setView('outline')}
            >
              Outline
            </Button>
            <Button
              type="button"
              size="sm"
              variant={view === 'preview' ? 'primary' : 'secondary'}
              aria-pressed={view === 'preview'}
              onClick={() => setView('preview')}
            >
              Preview &amp; rotate
            </Button>
          </div>
        </header>

        <div className={styles.panels}>
          <section
            className={clsx(
              styles.panel,
              view !== 'outline' && styles.hiddenOnSmall,
            )}
            aria-label="Outline"
          >
            <p className={styles.hint}>
              Drag the blue dots to the corners, then the white dots onto any
              curved edges.
            </p>
            <div className={styles.stage}>
              {/* eslint-disable-next-line @next/next/no-img-element -- a local file has nothing to optimize */}
              <img
                ref={imageRef}
                className={styles.image}
                src={imageUrl}
                alt="Photo to crop"
                draggable={false}
                onError={onUnreadable}
              />
              <button
                type="button"
                className={styles.inside}
                style={{
                  clipPath: `polygon(${outline
                    .map(({ x, y }) => `${toPercent(x)} ${toPercent(y)}`)
                    .join(', ')})`,
                }}
                aria-label="Whole outline. Use the arrow keys to move it."
                onPointerDown={(event) => handlePointerDown(event, WHOLE)}
                onPointerMove={handlePointerMove}
                onLostPointerCapture={() => setDrag(null)}
                onKeyDown={(event) => handleKeyDown(event, WHOLE)}
              />
              <svg
                className={styles.overlay}
                viewBox="0 0 1 1"
                preserveAspectRatio="none"
                aria-hidden
              >
                {/* Two shapes in one path, so `evenodd` shades only what's outside the outline */}
                <path
                  className={styles.shade}
                  fillRule="evenodd"
                  d={`M0,0H1V1H0Z M${outlinePoints}Z`}
                />
                <polygon className={styles.outline} points={outlinePoints} />
              </svg>

              {HANDLES.map(({ label, target }) => {
                const point = getTargetPoint(shape, target);
                return (
                  <button
                    key={label}
                    type="button"
                    className={clsx(
                      styles.handle,
                      target.type === 'curve' && styles.curve,
                      drag?.target === target && styles.dragging,
                    )}
                    style={{ left: toPercent(point.x), top: toPercent(point.y) }}
                    aria-label={`${label}. Use the arrow keys to move it.`}
                    onPointerDown={(event) => handlePointerDown(event, target)}
                    onPointerMove={handlePointerMove}
                    onLostPointerCapture={() => setDrag(null)}
                    onKeyDown={(event) => handleKeyDown(event, target)}
                  />
                );
              })}

              {drag && drag.target.type !== 'whole' && (
                <Magnifier
                  imageUrl={imageUrl}
                  point={getTargetPoint(shape, drag.target)}
                  width={drag.width}
                  height={drag.height}
                />
              )}
            </div>
          </section>

          <section
            className={clsx(
              styles.panel,
              view !== 'preview' && styles.hiddenOnSmall,
            )}
            aria-label="Preview"
          >
            <p className={styles.hint}>
              If the text isn&rsquo;t level, rotate it to match the guide lines.
            </p>
            <CropPreview photo={photo} shape={previewShape} />
            <Slider
              label="Rotate"
              value={shape.rotation}
              min={-MAX_ROTATION}
              max={MAX_ROTATION}
              step={0.1}
              formatValue={(degrees) => `${degrees.toFixed(1)}°`}
              disabled={isCropping}
              onChange={(rotation) => setShape({ ...shape, rotation })}
            />
          </section>
        </div>

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <footer className={styles.actions}>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isCropping}
            onClick={onCancel}
          >
            Cancel
          </Button>
          {onSkip && (
            <Button
              type="button"
              variant="secondary"
              size="sm"
              disabled={isCropping}
              onClick={onSkip}
            >
              Use full photo
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            loading={isCropping}
            // Moves focus into the dialog, so Escape and Tab work right away
            autoFocus
            onClick={handleCrop}
          >
            Crop
          </Button>
        </footer>
      </div>
    </Modal>
  );
}

/** A close-up of the handle being dragged, which a finger would otherwise cover */
function Magnifier({
  imageUrl,
  point,
  width,
  height,
}: {
  imageUrl: string;
  point: Point;
  width: number;
  height: number;
}) {
  const offset = (position: number, length: number) =>
    MAGNIFIER_SIZE_PX / 2 - position * length * MAGNIFIER_ZOOM;

  return (
    <div
      className={clsx(styles.magnifier, point.x < 0.5 && styles.right)}
      aria-hidden
      style={{
        backgroundImage: `url("${imageUrl}")`,
        backgroundSize: `${width * MAGNIFIER_ZOOM}px ${height * MAGNIFIER_ZOOM}px`,
        backgroundPosition: `${offset(point.x, width)}px ${offset(point.y, height)}px`,
      }}
    />
  );
}
