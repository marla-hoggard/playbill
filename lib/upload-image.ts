import { z } from 'zod';
import { resizeImage } from '@/lib/resize-image';
import { type SignUploadData, ZSignedUpload } from '@/types/image';

/** Cloudinary's limit for an image on the free plan */
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

/** The image can't be shrunk by this browser, and is too large to upload as it is */
export class ImageTooLargeError extends Error {
  constructor() {
    super('This photo is too large. Please try a JPEG, or one under 10 MB.');
    this.name = 'ImageTooLargeError';
  }
}

const ZUploadResult = z.object({ secure_url: z.url() });

/**
 * Shrinks an image to fit within `maxEdge`, uploads it from the browser to Cloudinary, and returns
 * its URL. Uploading the same file twice returns the same image, so it's safe to retry.
 * With `replaceHeadshotOf`, overwrites that cast member's headshot instead. Its URL keeps the
 * same path, with a new version number so browsers don't show the old crop from their cache.
 */
export async function uploadImage(
  file: File,
  {
    kind,
    labels,
    replaceHeadshotOf,
    maxEdge,
  }: Pick<SignUploadData, 'kind' | 'labels' | 'replaceHeadshotOf'> & { maxEdge?: number },
): Promise<string> {
  // Cloudinary converts formats this browser can't read, so those can go up as they are
  const image = (await resizeImage(file, maxEdge)) ?? file;
  if (image.size > MAX_UPLOAD_BYTES) throw new ImageTooLargeError();

  // Hashes the original because browsers compress differently, so the resized
  // bytes would give the same photo a different name on another device
  const data: SignUploadData = { kind, hash: await hashFile(file), labels, replaceHeadshotOf };
  const signResponse = await fetch('/api/images', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
  });
  if (!signResponse.ok) {
    throw new Error(`Signing the upload failed (${signResponse.status})`);
  }
  const { url, fields } = ZSignedUpload.parse(await signResponse.json());

  const body = new FormData();
  for (const [name, value] of Object.entries(fields)) {
    body.append(name, value);
  }
  body.append('file', image);

  const uploadResponse = await fetch(url, { method: 'POST', body });
  if (!uploadResponse.ok) {
    throw new Error(
      `Cloudinary rejected the upload (${uploadResponse.status}): ${await uploadResponse.text()}`,
    );
  }
  return ZUploadResult.parse(await uploadResponse.json()).secure_url;
}

async function hashFile(file: File): Promise<string> {
  // crypto.subtle only exists over HTTPS or on localhost, not at a local network address
  const digest = await crypto.subtle.digest(
    'SHA-256',
    await file.arrayBuffer(),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}
