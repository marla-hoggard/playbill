import { v2 as cloudinary } from 'cloudinary';
import { z } from 'zod';
import {
  type ImageKind,
  type SignedUpload,
  type SignUploadData,
  ZSignUploadData,
} from '@/types/image';

const ZCloudinaryConfig = z.object({
  cloudName: z.string().min(1),
  apiKey: z.string().min(1),
  apiSecret: z.string().min(1),
  /** Top-level folder: `playbill` for real images, `playbill-test` for disposable ones */
  uploadRoot: z.string().min(1),
});
type CloudinaryConfig = z.infer<typeof ZCloudinaryConfig>;

const FOLDERS: Record<ImageKind, string> = {
  cover: 'covers',
  headshot: 'headshots',
  // Whole playbill pages that headshots are cropped from, kept so they can be re-cropped later
  rawHeadshots: 'raw_headshots',
};

const ALLOWED_FORMATS = 'jpg,png,webp,avif,heic,heif';

function createImageService(config: Partial<CloudinaryConfig>) {
  const service = {
    /**
     * Authorizes one upload, sent directly from the browser to Cloudinary.
     *
     * Images are named by a hash of the original file and never overwritten, so uploading the same
     * file again, even from another environment, returns the image that's already there.
     * Dev and prod share images this way, so don't delete one just because this database
     * has stopped using it.
     *
     * The exception is a re-cropped headshot: given the URL of the headshot it replaces, the upload
     * overwrites that image, keeping its name (the hash of its first crop), so re-cropping never
     * piles up copies. Only an image in this environment's own headshots folder is overwritten;
     * any other, such as a prod image in a preview database copied from prod, gets a new image.
     */
    signUpload(data: SignUploadData, replacingUrl?: string | null): SignedUpload {
      const { kind, hash, labels } = ZSignUploadData.parse(data);
      // Checked here rather than on import so the app can build and run without Cloudinary
      const parsedConfig = ZCloudinaryConfig.safeParse(config);
      if (!parsedConfig.success) {
        throw new Error('Cloudinary environment variables are missing');
      }
      const { cloudName, apiKey, apiSecret, uploadRoot } = parsedConfig.data;

      const context = toContext({
        show: labels.show,
        original_filename: labels.originalFilename,
      });
      const replacedId =
        kind === 'headshot' && replacingUrl
          ? getPublicId(replacingUrl, cloudName, `${uploadRoot}/${FOLDERS.headshot}/`)
          : null;
      // Cloudinary rejects the upload if the browser adds to or changes any of these
      const params = {
        allowed_formats: ALLOWED_FORMATS,
        ...(context && { context }),
        // Clears Cloudinary's cached copies of the image being replaced
        ...(replacedId && { invalidate: 'true' }),
        overwrite: replacedId ? 'true' : 'false',
        public_id: replacedId ?? `${uploadRoot}/${FOLDERS[kind]}/${hash}`,
        tags: kind,
        timestamp: String(Math.floor(Date.now() / 1000)),
      };

      return {
        url: `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`,
        fields: {
          ...params,
          api_key: apiKey,
          signature: cloudinary.utils.api_sign_request(params, apiSecret),
        },
      };
    },
  };

  return service;
}

/**
 * The Cloudinary name of an uploaded image from its URL, such as `playbill/headshots/abc` from
 * `https://res.cloudinary.com/<cloud>/image/upload/v123/playbill/headshots/abc.jpg`.
 * Null unless the image is in this account, under `folder`.
 */
function getPublicId(url: string, cloudName: string, folder: string): string | null {
  const prefix = `https://res.cloudinary.com/${cloudName}/image/upload/`;
  if (!url.startsWith(prefix)) return null;
  const match = /^(?:v\d+\/)?([^.]+)\.[a-z0-9]+$/i.exec(url.slice(prefix.length));
  const publicId = match?.[1];
  return publicId?.startsWith(folder) ? publicId : null;
}

/** Formats labels as Cloudinary's `key=value|key=value`, escaping its two delimiters */
function toContext(labels: Record<string, string | undefined>): string {
  return Object.entries(labels)
    .filter(([, value]) => value)
    .map(([key, value]) => `${key}=${value?.replace(/[=|]/g, '\\$&')}`)
    .join('|');
}

/**
 * The primary export, the production singleton, used by Server Actions, API routes, etc.
 * Uses the Cloudinary account from the CLOUDINARY_* environment variables
 */
export default createImageService({
  cloudName: process.env.CLOUDINARY_CLOUD_NAME,
  apiKey: process.env.CLOUDINARY_API_KEY,
  apiSecret: process.env.CLOUDINARY_API_SECRET,
  uploadRoot: process.env.CLOUDINARY_UPLOAD_ROOT,
});

/**
 * Factory function to create a new image service with custom Cloudinary settings
 * Use this for testing
 */
export { createImageService };
