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

/** One person in one role on a playbill's cast list page, as the AI read it */
export const ZFoundRole = z.object({
  /** As billed, which can be several roles on one line. Blank if the AI couldn't read it. */
  role: z.string().trim(),
  name: z.string().trim().min(1),
});
export type FoundRole = z.infer<typeof ZFoundRole>;

export const ZFindCastListResult = z.object({
  /** In billing order */
  roles: z.array(ZFoundRole),
  /**
   * What the AI left out, such as understudies. Models differ in how much they write: some give
   * only a section's title, others all of its text.
   */
  skipped: z.array(z.string()),
  /** Which AI model read the page, to compare models while tuning */
  model: z.string(),
});
export type FindCastListResult = z.infer<typeof ZFindCastListResult>;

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
