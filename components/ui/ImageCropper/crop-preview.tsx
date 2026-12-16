'use client';

import { useEffect, useRef, useState } from 'react';
import { type CropShape, drawCropped, readPixels } from '@/lib/crop-image';
import styles from './crop-preview.module.css';

// Small enough to redraw while dragging. The source is larger because only part of it is shown.
const SOURCE_MAX_EDGE_PX = 1200;
const PREVIEW_MAX_EDGE_PX = 800;

/** Shows the finished image as the crop changes, under guide lines for checking it's level */
export default function CropPreview({
  photo,
  shape,
}: {
  photo: File;
  shape: CropShape;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [source, setSource] = useState<ImageData | null>(null);

  // Reads the photo's pixels once, so each redraw doesn't have to open the file again
  useEffect(() => {
    let isCurrent = true;
    readPixels(photo, SOURCE_MAX_EDGE_PX)
      .then((pixels) => {
        if (isCurrent) setSource(pixels);
      })
      .catch((error) => console.error('Could not preview the crop:', error));
    return () => {
      isCurrent = false;
    };
  }, [photo]);

  // Redraws the preview when the photo has loaded, and whenever the crop changes
  useEffect(() => {
    if (!source || !canvasRef.current) return;
    drawCropped(canvasRef.current, source, shape, PREVIEW_MAX_EDGE_PX);
  }, [source, shape]);

  return (
    <div className={styles.preview}>
      <div className={styles.image}>
        <canvas
          ref={canvasRef}
          className={styles.canvas}
          role="img"
          aria-label="Preview of the cropped photo"
        />
        <div className={styles.guides} aria-hidden />
      </div>
    </div>
  );
}
