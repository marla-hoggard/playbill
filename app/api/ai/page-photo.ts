import type { AiImage } from '@/server/services/ai.service';
import castService from '@/server/services/cast.service';
import { getCurrentUser } from '@/server/auth/session';
import { AppError } from '@/server/errors';
import { ZAiImageType } from '@/types/ai';

/**
 * For all of a request's photos together, since Vercel rejects request bodies over 4.5 MB. The
 * browser shrinks each photo to around 1 MB.
 */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

interface PagePhoto {
  /** The first photo, for a route that takes only one */
  image: AiImage;
  /** Every photo, in the order sent */
  images: AiImage[];
  /** The names of the performance's saved cast, whose spelling the AI should reuse */
  knownNames: string[];
  form: FormData;
}

/**
 * Answers a signed-in user's request to read a photo of a playbill page with AI, with what
 * `readPage` returns. Takes form data: `image` (the photo, repeated for each page up to
 * `maxPhotos`) and `performanceId`, along with any fields of the route's own, which `readPage`
 * gets in `form`.
 */
export async function respondToPagePhoto(
  request: Request,
  {
    signInMessage,
    maxPhotos = 1,
    readPage,
  }: {
    signInMessage: string;
    maxPhotos?: number;
    readPage: (photo: PagePhoto) => Promise<unknown>;
  },
): Promise<Response> {
  if (!(await getCurrentUser())) {
    return Response.json({ message: signInMessage }, { status: 401 });
  }

  const form = await request.formData().catch(() => null);
  const entries = form?.getAll('image') ?? [];
  const performanceId = form?.get('performanceId');
  const photos = entries.flatMap((file) => {
    const mimeType = ZAiImageType.safeParse(file instanceof File ? file.type : null);
    return file instanceof File && mimeType.success ? [{ file, mimeType: mimeType.data }] : [];
  });
  if (
    !form ||
    !photos.length ||
    photos.length !== entries.length ||
    typeof performanceId !== 'string'
  ) {
    return Response.json({ message: 'Choose a JPEG, PNG, WebP or HEIC photo' }, { status: 400 });
  }
  if (photos.length > maxPhotos) {
    return Response.json(
      { message: maxPhotos === 1 ? 'Choose one photo' : `Choose up to ${maxPhotos} photos` },
      { status: 400 },
    );
  }
  const totalBytes = photos.reduce((total, { file }) => total + file.size, 0);
  if (totalBytes > MAX_IMAGE_BYTES) {
    return Response.json(
      {
        message:
          photos.length === 1 ? 'This photo is too large' : 'These photos are too large together',
      },
      { status: 413 },
    );
  }

  try {
    const knownNames = await castService.getCastNames(performanceId);
    const images = await Promise.all(
      photos.map(async ({ file, mimeType }) => ({
        data: new Uint8Array(await file.arrayBuffer()),
        mimeType,
      })),
    );
    const result = await readPage({ image: images[0], images, knownNames, form });
    return Response.json(result);
  } catch (error) {
    // The user left the page, so nobody gets this answer. 499 is the usual code for it in logs.
    if (request.signal.aborted) return new Response(null, { status: 499 });
    if (error instanceof AppError) {
      return Response.json({ message: error.message }, { status: error.statusCode });
    }
    console.error('Could not read the page photo:', error);
    return Response.json({ message: 'Something went wrong' }, { status: 500 });
  }
}
