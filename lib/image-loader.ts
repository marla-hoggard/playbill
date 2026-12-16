'use client';

import type { ImageLoaderProps } from 'next/image';

const CLOUDINARY_UPLOAD_URL =
  /^(https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\/)(.+)$/;

/** Whether the loader can resize this image */
export function isCloudinaryImage(src: string): boolean {
  return CLOUDINARY_UPLOAD_URL.test(src);
}

/**
 * The loader for every `next/image` (see `images.loaderFile` in next.config.ts).
 * Has Cloudinary resize and compress its own images. Any other image loads as is.
 */
export default function imageLoader({ src, width, quality }: ImageLoaderProps) {
  const match = CLOUDINARY_UPLOAD_URL.exec(src);
  if (!match) return src;

  const [, base, path] = match;
  // c_limit only ever shrinks, f_auto converts formats a browser can't show, such as HEIC
  return `${base}c_limit,w_${width},f_auto,q_${quality ?? 'auto'}/${path}`;
}
