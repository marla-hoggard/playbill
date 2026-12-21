import aiService, { PRECISE_HEADSHOTS_MODEL } from '@/server/services/ai.service';
import { respondToPagePhoto } from '../page-photo';

// Longer than the AI service's request timeout, so a slow reply ends as an error message
// rather than the platform cutting the response off
export const maxDuration = 120;

/**
 * Finds the headshots on a photo of a playbill page, for a signed-in user.
 * Takes form data: `image` (the photo), `performanceId` (whose cast names the AI should reuse),
 * and optionally `precise=true`, to try again with the model that places corners well without
 * snapping, when the browser couldn't find the printed edges.
 */
export async function POST(request: Request) {
  return respondToPagePhoto(request, {
    signInMessage: 'Sign in to import headshots',
    readPage: ({ image, knownNames, form }) =>
      aiService.findHeadshots(image, {
        knownNames,
        signal: request.signal,
        ...(form.get('precise') === 'true' && { model: PRECISE_HEADSHOTS_MODEL }),
      }),
  });
}
