import aiService from '@/server/services/ai.service';
import { respondToPagePhoto } from '../page-photo';

// Longer than the AI service's request timeout, so a slow reply ends as an error message
// rather than the platform cutting the response off
export const maxDuration = 120;

/**
 * Reads the roles on a photo of a playbill's cast list, for a signed-in user. Saves nothing.
 * Takes form data: `image` (the photo) and `performanceId` (whose cast names the AI should reuse).
 */
export async function POST(request: Request) {
  return respondToPagePhoto(request, {
    signInMessage: 'Sign in to import a cast list',
    readPage: ({ image, knownNames }) =>
      aiService.findCastList(image, { knownNames, signal: request.signal }),
  });
}
