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

const FOLDERS: Record<ImageKind, string> = { cover: 'covers' };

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
     */
    signUpload(data: SignUploadData): SignedUpload {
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
      // Cloudinary rejects the upload if the browser adds to or changes any of these
      const params = {
        allowed_formats: ALLOWED_FORMATS,
        ...(context && { context }),
        overwrite: 'false',
        public_id: `${uploadRoot}/${FOLDERS[kind]}/${hash}`,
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
