import { z } from 'zod';

/**
 * What an image is of. Decides which folder it's stored in.
 * A page is a photo of a whole playbill page, kept so its headshots can be cropped again later.
 */
export const ZImageKind = z.enum(['cover', 'headshot', 'rawHeadshots']);
export type ImageKind = z.infer<typeof ZImageKind>;

export const ZSignUploadData = z.object({
  kind: ZImageKind,
  /** Hex SHA-256 of the file the user chose, before any resizing, which becomes its filename */
  hash: z.string().regex(/^[0-9a-f]{64}$/, 'Invalid image hash'),
  /** Details that make the image easier to find in Cloudinary. The app never reads them back. */
  labels: z.object({
    show: z.string().trim().max(200).optional(),
    originalFilename: z.string().trim().max(200).optional(),
  }),
  /** A re-crop: overwrites this cast member's current headshot instead of adding an image */
  replaceHeadshotOf: z.string().min(1).optional(),
});
export type SignUploadData = z.infer<typeof ZSignUploadData>;

/** Everything the browser needs to send a file to Cloudinary */
export const ZSignedUpload = z.object({
  url: z.url(),
  /** Form fields to send, unchanged, along with the file */
  fields: z.record(z.string(), z.string()),
});
export type SignedUpload = z.infer<typeof ZSignedUpload>;

/** A position in an image, or a distance, as a fraction of its width and height */
export const ZPoint = z.object({ x: z.number(), y: z.number() });
export type Point = z.infer<typeof ZPoint>;

/** A point that one side of the outline passes through, pulling it away from a straight line */
export const ZCurvePoint = z.object({
  /** How far along the side it is, from 0 to 1 in the finished rectangle */
  position: z.number().min(0).max(1),
  /** The distance from the straight line between the corners */
  offset: ZPoint,
});
export type CurvePoint = z.infer<typeof ZCurvePoint>;

/** The outline of something in a photo, such as a page, that should become a rectangle */
export const ZCropShape = z.object({
  /** Top left, top right, bottom right, bottom left */
  corners: z.tuple([ZPoint, ZPoint, ZPoint, ZPoint]).readonly(),
  /**
   * Top, right, bottom, left. Each runs left to right or top to bottom, in order of position.
   * The top and bottom need two points because a bound page curls sharply near its spine and is
   * almost flat after that, which a single arc can't follow.
   */
  curves: z
    .tuple([
      z.array(ZCurvePoint),
      z.array(ZCurvePoint),
      z.array(ZCurvePoint),
      z.array(ZCurvePoint),
    ])
    .readonly(),
  /** Degrees to turn the flattened image clockwise */
  rotation: z.number(),
});
export type CropShape = z.infer<typeof ZCropShape>;

/**
 * Where a headshot was cropped from, so it can be cropped again: the photo of the playbill page
 * it's on, and its outline there. Saved with the cast member, since members of one cast can come
 * from different pages, or from a second attempt at the same one.
 */
export const ZHeadshotSource = z.object({
  /** Raise when the shape's format changes, and convert the saved ones */
  version: z.literal(1),
  pageUrl: z.url(),
  shape: ZCropShape,
});
export type HeadshotSource = z.infer<typeof ZHeadshotSource>;
