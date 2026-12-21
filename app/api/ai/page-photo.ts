import type { AiImage } from '@/server/services/ai.service';
import castService from '@/server/services/cast.service';
import { getCurrentUser } from '@/server/auth/session';
import { AppError } from '@/server/errors';
import { ZAiImageType } from '@/types/ai';

/** Vercel rejects request bodies over 4.5 MB. The browser shrinks photos well under this. */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

interface PagePhoto {
  image: AiImage;
  /** The names of the performance's saved cast, whose spelling the AI should reuse */
  knownNames: string[];
  form: FormData;
}

/**
 * Answers a signed-in user's request to read a photo of a playbill page with AI, with what
 * `readPage` returns. Takes form data: `image` (the photo) and `performanceId`, along with any
 * fields of the route's own, which `readPage` gets in `form`.
 */
export async function respondToPagePhoto(
  request: Request,
  {
    signInMessage,
    readPage,
  }: { signInMessage: string; readPage: (photo: PagePhoto) => Promise<unknown> },
): Promise<Response> {
  if (!(await getCurrentUser())) {
    return Response.json({ message: signInMessage }, { status: 401 });
  }

  const form = await request.formData().catch(() => null);
  const image = form?.get('image');
  const performanceId = form?.get('performanceId');
  const mimeType = ZAiImageType.safeParse(image instanceof File ? image.type : null);
  if (
    !form ||
    !(image instanceof File) ||
    typeof performanceId !== 'string' ||
    !mimeType.success
  ) {
    return Response.json(
      { message: 'Choose a JPEG, PNG, WebP or HEIC photo' },
      { status: 400 },
    );
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return Response.json({ message: 'This photo is too large' }, { status: 413 });
  }

  try {
    const knownNames = await castService.getCastNames(performanceId);
    const result = await readPage({
      image: { data: new Uint8Array(await image.arrayBuffer()), mimeType: mimeType.data },
      knownNames,
      form,
    });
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
