/**
 * Enough detail to zoom in on a playbill cover, while keeping a phone photo to around 1 MB
 * instead of 3-10 MB
 */
export const MAX_EDGE_PX = 2000;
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
 * Draws an image file onto a canvas, shrunk to fit within `maxEdge`. Returns null if this browser
 * can't read the format (such as HEIC in Chrome).
 */
export async function drawToCanvas(
  file: File,
  maxEdge: number,
): Promise<HTMLCanvasElement | null> {
  // Applies the photo's EXIF rotation, which isn't carried over to the canvas
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  }).catch(() => null);
  if (!bitmap) return null;

  try {
    const { width, height } = fitWithin(bitmap, maxEdge);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = getContext(canvas);

    // JPEG has no transparency, and would turn it black
    context.fillStyle = '#fff';
    context.fillRect(0, 0, width, height);
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, width, height);
    return canvas;
  } finally {
    bitmap.close();
  }
}

export function getContext(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas is not available');
  return context;
}

export function canvasToJpeg(
  canvas: HTMLCanvasElement,
  quality: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) =>
        blob ? resolve(blob) : reject(new Error('Could not save image')),
      'image/jpeg',
      quality,
    );
  });
}

/**
 * Shrinks an image in the browser and saves it as a JPEG, or returns null if this browser can't
 * read the format.
 *
 * Small images are re-saved too, because that drops the photo's metadata, including where it was taken.
 */
export async function resizeImage(
  file: File,
  maxEdge = MAX_EDGE_PX,
): Promise<Blob | null> {
  const canvas = await drawToCanvas(file, maxEdge);
  return canvas && canvasToJpeg(canvas, JPEG_QUALITY);
}
