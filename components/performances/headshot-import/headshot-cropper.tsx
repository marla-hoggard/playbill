'use client';

import { useEffect, useEffectEvent, useState } from 'react';
import ImageCropper from '@/components/ui/ImageCropper/image-cropper';
import {
  type CropShape,
  cropImages,
  cutRegion,
  getShapeWithMargin,
  getRegionAround,
  type Region,
  shapeInPhoto,
  shapeInRegion,
} from '@/lib/crop-image';

/** How much of the page to show around the headshot, as a fraction of its size on each side */
const REGION_PADDING = 0.6;
/** Big enough for any page, which is how headshots are shown */
export const HEADSHOT_MAX_EDGE = 1200;
/** How much of the page to show around each crop when reviewing, as a fraction of its size */
export const CONTEXT_MARGIN = 0.12;

/** Crops each headshot with some of the page around it, reading the page once */
export function renderContexts(page: File, shapes: CropShape[]): Promise<(File | null)[]> {
  return cropImages(
    page,
    shapes.map((shape) => getShapeWithMargin(shape, CONTEXT_MARGIN).shape),
    HEADSHOT_MAX_EDGE,
  );
}

/**
 * Crops each headshot, and the same with some of the page around it, reading the page once.
 * An outline that can't be flattened gives nulls.
 */
export async function renderHeadshots(
  page: File,
  shapes: CropShape[],
): Promise<{ image: File | null; context: File | null }[]> {
  const contexts = shapes.map((shape) => getShapeWithMargin(shape, CONTEXT_MARGIN).shape);
  const images = await cropImages(page, [...shapes, ...contexts], HEADSHOT_MAX_EDGE);
  return shapes.map((_, i) => ({ image: images[i], context: images[shapes.length + i] }));
}

interface Closeup {
  photo: File;
  url: string;
  region: Region;
}

interface HeadshotCropperProps {
  /** The photo of the whole page */
  page: File;
  /** The headshot's outline on the page */
  shape: CropShape;
  title: string;
  /** Receives the new outline on the page, and the headshot cropped with it */
  onCrop: (
    shape: CropShape,
    rendered: { image: File; context: File | null },
  ) => Promise<void>;
  onCancel: () => void;
  onUnreadable: () => void;
}

/**
 * Adjusts one headshot's outline in a close-up of the page around it, since on a photo of the
 * whole page it would be too small to drag. The outline is converted to and from the close-up, so
 * the headshot is still cropped from the page at full detail.
 */
export default function HeadshotCropper({
  page,
  shape,
  title,
  onCrop,
  onCancel,
  onUnreadable,
}: HeadshotCropperProps) {
  const [closeup, setCloseup] = useState<Closeup | null>(null);
  // Called from the effect without restarting it, since the parent passes a new function each render
  const handleUnreadable = useEffectEvent(onUnreadable);

  useEffect(() => {
    let url: string | null = null;
    let cancelled = false;
    const region = getRegionAround(shape, REGION_PADDING);
    cutRegion(page, region)
      .then((photo) => {
        if (cancelled) return;
        url = URL.createObjectURL(photo);
        setCloseup({ photo, url, region });
      })
      .catch((error) => {
        console.error('Could not cut out the headshot:', error);
        if (!cancelled) handleUnreadable();
      });
    return () => {
      cancelled = true;
      if (url) URL.revokeObjectURL(url);
    };
    // The parent closes the dialog before it changes either, so this runs once per headshot
  }, [page, shape]);

  if (!closeup) return null;

  return (
    <ImageCropper
      photo={closeup.photo}
      imageUrl={closeup.url}
      initialShape={shapeInRegion(shape, closeup.region)}
      title={title}
      onCrop={async (closeupShape) => {
        const pageShape = shapeInPhoto(closeupShape, closeup.region);
        const [{ image, context }] = await renderHeadshots(page, [pageShape]);
        if (!image) throw new Error('This outline can’t be cropped');
        await onCrop(pageShape, { image, context });
      }}
      onCancel={onCancel}
      onUnreadable={onUnreadable}
    />
  );
}
