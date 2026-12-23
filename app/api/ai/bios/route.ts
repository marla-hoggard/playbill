import aiService from '@/server/services/ai.service';
import { MAX_BIO_PHOTOS } from '@/types/ai';
import { respondToPagePhoto } from '../page-photo';

// Longer than the AI service's request timeout, so a slow reply ends as an error message
// rather than the platform cutting the response off
export const maxDuration = 120;

/**
 * Reads the bios on photos of a playbill's bio pages, in page order, for a signed-in user. Saves
 * nothing. Takes form data: `image` (once for each photo, in page order) and `performanceId`
 * (whose cast names the AI should reuse).
 */
export async function POST(request: Request) {
  return respondToPagePhoto(request, {
    signInMessage: 'Sign in to import bios',
    maxPhotos: MAX_BIO_PHOTOS,
    readPage: ({ images, knownNames }) =>
      aiService.findBios(images, { knownNames, signal: request.signal }),
  });
}
