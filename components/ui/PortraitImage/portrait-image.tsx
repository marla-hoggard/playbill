'use client';

import { useState } from 'react';
import { clsx } from 'clsx';
import Image from 'next/image';
import { isCloudinaryImage } from '@/lib/image-loader';
import styles from './portrait-image.module.css';

// Close to the shape of playbill headshots and covers
const PORTRAIT_SIZES_PX = {
  sm: { width: 48, height: 64 },
  lg: { width: 96, height: 128 },
} as const;

export interface PortraitImageProps {
  imageUrl?: string | null;
  /**
   * The accessible label. Pass `""` when the same text is already visible beside the image,
   * to hide it from assistive tech so it isn't announced twice.
   */
  alt: string;
  /** Shown when there is no image or it fails to load */
  fallback: React.ReactNode;
  size?: keyof typeof PORTRAIT_SIZES_PX;
  /** Crops the image to fill the 3:4 frame, instead of showing all of it at its own shape */
  fitFrame?: boolean;
  className?: string;
}

/**
 * A portrait image at its own shape, or cropped to a 3:4 frame with `fitFrame`. This is the shared
 * layer under components for specific kinds of image, such as Headshot and ShowCover. Use those
 * instead where one fits.
 */
export default function PortraitImage({
  imageUrl,
  alt,
  fallback,
  size = 'sm',
  fitFrame = false,
  className,
}: PortraitImageProps) {
  // Track the URL that failed rather than a boolean, so a new imageUrl gets a fresh attempt
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl) && imageUrl !== failedUrl;

  // With an image, the <img> alt carries the label. The fallback is
  // labelled as a whole, so screen readers don't spell out initials.
  const a11yProps =
    alt === ''
      ? { 'aria-hidden': true }
      : showImage
        ? {}
        : { role: 'img', 'aria-label': alt };

  return (
    <span
      className={clsx(
        styles.portrait,
        size === 'lg' && styles.lg,
        // The fallback has no shape of its own, so it always gets the frame
        (fitFrame || !showImage) && styles.frame,
        className,
      )}
      {...a11yProps}
    >
      {showImage && imageUrl ? (
        <Image
          className={styles.image}
          src={imageUrl}
          alt={alt}
          width={PORTRAIT_SIZES_PX[size].width}
          height={PORTRAIT_SIZES_PX[size].height}
          // Image URLs can come from any host, but only Cloudinary's can be resized
          unoptimized={!isCloudinaryImage(imageUrl)}
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        fallback
      )}
    </span>
  );
}
