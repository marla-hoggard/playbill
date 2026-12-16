/**
 * Enough detail to zoom in on a playbill cover, while keeping a phone photo to around 1 MB
 * instead of 3-10 MB
 */
const MAX_EDGE_PX = 2000;
const JPEG_QUALITY = 0.85;

/** The dimensions that fit within `maxEdge`, keeping the proportions. Never enlarges. */
export function fitWithin(
  { width, height }: { width: number; height: number },
  maxEdge: number,
): { width: number; height: number } {
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

/**
 * Shrinks an image in the browser and saves it as a JPEG, or returns null if this browser can't
 * read the format (such as HEIC in Chrome).
 *
 * Small images are re-saved too, because that drops the photo's metadata, including where it was taken.
 */
export async function resizeImage(file: File): Promise<Blob | null> {
  // Applies the photo's EXIF rotation, which would otherwise be lost with the metadata
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  }).catch(() => null);
  if (!bitmap) return null;

  try {
    const { width, height } = fitWithin(bitmap, MAX_EDGE_PX);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('Canvas is not available');

    // JPEG has no transparency, and would turn it black
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);

    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) =>
          blob ? resolve(blob) : reject(new Error('Could not resize image')),
        'image/jpeg',
        JPEG_QUALITY,
      );
    });
  } finally {
    bitmap.close();
  }
}
