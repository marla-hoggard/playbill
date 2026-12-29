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

/** One person's bio on a playbill's bio pages, as the AI read it */
export const ZFoundBio = z.object({
  /** In normal capitalization, even when the playbill prints it in capitals */
  name: z.string().trim().min(1),
  /** As printed after the name, without understudy credits. Blank when none is printed. */
  role: z.string().trim(),
  /**
   * The bio's text, with italics wrapped in asterisks, as in "*Wicked*", and paragraphs on lines of
   * their own. Begins with the person's first name when the printed text continues the name in
   * its header, as in "JANE DOE is thrilled": "Jane is thrilled".
   */
  bio: z.string().trim().min(1),
});
export type FoundBio = z.infer<typeof ZFoundBio>;

export const ZFindBiosResult = z.object({
  /**
   * Everyone with a bio on the pages, in reading order, including any who aren't in the cast,
   * such as the creative team, for the user to add or leave out
   */
  bios: z.array(ZFoundBio),
  /** Which AI model read the pages, shown to the user and to compare models while tuning */
  model: z.string(),
  /**
   * The main model was unavailable or its reply couldn't be read, so a backup read the pages, which reads bios less accurately.
   * The user is told, to check closely or try again later.
   */
  isBackupModel: z.boolean(),
});
export type FindBiosResult = z.infer<typeof ZFindBiosResult>;

/**
 * The most photos of bio pages read at once. A spread of bios usually fits in one or two photos,
 * plus any inserts, and more would run past the size limit for a request, at around 1 MB a photo.
 */
export const MAX_BIO_PHOTOS = 4;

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
