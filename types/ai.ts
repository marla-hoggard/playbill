import { z } from 'zod';
import { ZPoint } from '@/types/image';

/** One picture on a playbill's headshot page, as the AI read it */
export const ZFoundHeadshot = z.object({
  /** In normal capitalization, even when the playbill prints it in capitals */
  name: z.string().trim().min(1),
  /**
   * The corners of the picture alone, without its caption: top left, top right, bottom right,
   * bottom left, as fractions of the photo. They follow the tilt of a photo taken at an angle.
   */
  corners: z.tuple([ZPoint, ZPoint, ZPoint, ZPoint]),
});
export type FoundHeadshot = z.infer<typeof ZFoundHeadshot>;

export const ZFindHeadshotsResult = z.object({
  /** In reading order: rows top to bottom, then left to right */
  headshots: z.array(ZFoundHeadshot),
  /** Which AI model read the page, to compare models while tuning */
  model: z.string(),
});
export type FindHeadshotsResult = z.infer<typeof ZFindHeadshotsResult>;

/**
 * Formats a photo can be in when sent to the AI. The browser converts photos to JPEG when it can,
 * but some browsers can't read HEIC, so those are sent as they are.
 */
export const AI_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/heic',
  'image/heif',
] as const;
export const ZAiImageType = z.enum(AI_IMAGE_TYPES);
export type AiImageType = z.infer<typeof ZAiImageType>;
