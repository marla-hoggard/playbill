'use client';

import { useState } from 'react';
import { clsx } from 'clsx';
import Image from 'next/image';
import styles from './headshot.module.css';

// Playbill headshots are portrait rectangles, close to 3:4
const HEADSHOT_SIZES_PX = {
  sm: { width: 48, height: 64 },
  lg: { width: 96, height: 128 },
} as const;

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0];
  const last = words.length > 1 ? words[words.length - 1] : '';
  return [first, last]
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

interface HeadshotProps {
  /** The performer's name: the accessible label, and the source of the initials fallback */
  name: string;
  imageUrl?: string | null;
  /**
   * The accessible label; defaults to `name`. Pass `""` when the name is already
   * visible beside the headshot, to hide it from assistive tech so the name isn't announced twice.
   */
  alt?: string;
  size?: keyof typeof HEADSHOT_SIZES_PX;
  className?: string;
}

/**
 * A performer's playbill headshot in a fixed 3:4 portrait frame.
 * Falls back to initials when there is no image or the image fails to load.
 * Labelled with the performer's name unless `alt` says otherwise.
 */
export default function Headshot({
  name,
  imageUrl,
  alt,
  size = 'sm',
  className,
}: HeadshotProps) {
  // Track the URL that failed rather than a boolean, so a new imageUrl gets a fresh attempt
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showImage = Boolean(imageUrl) && imageUrl !== failedUrl;
  // `??`, not `||`, so an explicit "" stays empty and marks the headshot decorative
  const label = alt ?? name;

  // With an image, the <img> alt carries the label. The initials fallback is
  // labelled as a whole, so screen readers don't spell out the letters.
  const a11yProps =
    label === ''
      ? { 'aria-hidden': true }
      : showImage
        ? {}
        : { role: 'img', 'aria-label': label };

  return (
    <span
      className={clsx(styles.headshot, size === 'lg' && styles.lg, className)}
      {...a11yProps}
    >
      {showImage && imageUrl ? (
        // `unoptimized` because image URLs can come from any host, and the Next
        // image optimizer throws for hosts missing from `images.remotePatterns`.
        // TODO(cloudinary): uploaded headshots will come from Cloudinary. Add a Cloudinary loader
        // (c_fill,g_face,f_auto,q_auto, at 2x the rendered size) for those URLs and keep `unoptimized` only for other hosts.
        <Image
          className={styles.image}
          src={imageUrl}
          alt={label}
          width={HEADSHOT_SIZES_PX[size].width}
          height={HEADSHOT_SIZES_PX[size].height}
          unoptimized
          onError={() => setFailedUrl(imageUrl)}
        />
      ) : (
        getInitials(name)
      )}
    </span>
  );
}
