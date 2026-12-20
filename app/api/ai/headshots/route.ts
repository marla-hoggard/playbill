import aiService, { PRECISE_HEADSHOTS_MODEL } from '@/server/services/ai.service';
import performanceService from '@/server/services/performance.service';
import { getCurrentUser } from '@/server/auth/session';
import { AppError } from '@/server/errors';
import { ZAiImageType } from '@/types/ai';

// Longer than the AI service's request timeout, so a slow reply ends as an error message
// rather than the platform cutting the response off
export const maxDuration = 120;

/** Vercel rejects request bodies over 4.5 MB. The browser shrinks photos well under this. */
const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

/**
 * Finds the headshots on a photo of a playbill page, for a signed-in user.
 * Takes form data: `image` (the photo), `performanceId` (whose cast names the AI should reuse),
 * and optionally `precise=true`, to try again with the model that places corners well without
 * snapping, when the browser couldn't find the printed edges.
 */
export async function POST(request: Request) {
  if (!(await getCurrentUser())) {
    return Response.json({ message: 'Sign in to import headshots' }, { status: 401 });
  }

  const form = await request.formData().catch(() => null);
  const image = form?.get('image');
  const performanceId = form?.get('performanceId');
  const mimeType = ZAiImageType.safeParse(image instanceof File ? image.type : null);
  if (!(image instanceof File) || typeof performanceId !== 'string' || !mimeType.success) {
    return Response.json(
      { message: 'Choose a JPEG, PNG, WebP or HEIC photo' },
      { status: 400 },
    );
  }
  if (image.size > MAX_IMAGE_BYTES) {
    return Response.json({ message: 'This photo is too large' }, { status: 413 });
  }

  try {
    const performance = await performanceService.getPerformanceById(performanceId);
    const result = await aiService.findHeadshots(
      { data: new Uint8Array(await image.arrayBuffer()), mimeType: mimeType.data },
      {
        knownNames: performance.castMembers.map(({ nameAsBilled }) => nameAsBilled),
        ...(form?.get('precise') === 'true' && { model: PRECISE_HEADSHOTS_MODEL }),
      },
    );
    return Response.json(result);
  } catch (error) {
    if (error instanceof AppError) {
      return Response.json({ message: error.message }, { status: error.statusCode });
    }
    console.error('Could not find headshots:', error);
    return Response.json({ message: 'Something went wrong' }, { status: 500 });
  }
}
