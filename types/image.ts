import { z } from 'zod';

/** What an image is of. Decides which folder it's stored in. */
export const ZImageKind = z.enum(['cover']);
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
});
export type SignUploadData = z.infer<typeof ZSignUploadData>;

/** Everything the browser needs to send a file to Cloudinary */
export const ZSignedUpload = z.object({
  url: z.url(),
  /** Form fields to send, unchanged, along with the file */
  fields: z.record(z.string(), z.string()),
});
export type SignedUpload = z.infer<typeof ZSignedUpload>;
