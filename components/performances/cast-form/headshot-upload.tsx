'use client';

import { useState } from 'react';
import ImageCropper from '@/components/ui/ImageCropper/image-cropper';
import PhotoButtons from '@/components/ui/PhotoButtons/photo-buttons';
import { type CropShape, cropImage, DEFAULT_CROP_SHAPE } from '@/lib/crop-image';
import { copyToMemory } from '@/lib/read-file';
import { ImageTooLargeError, uploadImage } from '@/lib/upload-image';
import styles from './cast-form.module.css';

interface HeadshotUploadProps {
  /** The cast member's name, or a description of them while it's empty */
  name: string;
  performanceName: string;
  hasHeadshot: boolean;
  disabled: boolean;
  /** Runs an upload, which the form waits for before it can be saved */
  trackUpload: (upload: () => Promise<void>) => Promise<void>;
  onUpload: (headshotUrl: string) => void;
}

/**
 * Picks a picture of one cast member, offers to crop it, and uploads it, for a show without a
 * headshots page to import. Their headshot only changes once the cast is saved, so this always adds
 * an image rather than overwriting the saved one.
 */
export function HeadshotUpload({
  name,
  performanceName,
  hasHeadshot,
  disabled,
  trackUpload,
  onUpload,
}: HeadshotUploadProps) {
  /** The photo open in the cropper, with an object URL for it, revoked when the cropper closes */
  const [cropping, setCropping] = useState<{ photo: File; url: string } | null>(null);
  const [status, setStatus] = useState<'idle' | 'reading' | 'uploading'>('idle');
  const [error, setError] = useState<string | null>(null);

  const handlePick = async (picked: File) => {
    setError(null);
    if (!picked.type.startsWith('image/')) {
      setError('Please choose an image');
      return;
    }
    setStatus('reading');
    try {
      const photo = await copyToMemory(picked);
      setCropping({ photo, url: URL.createObjectURL(photo) });
    } catch (readError) {
      console.error('Could not read the chosen headshot:', readError);
      setError(
        'Your device didn’t let us read that photo. Please choose it again, or try another one.',
      );
    } finally {
      setStatus('idle');
    }
  };

  const closeCropper = () => {
    if (cropping) URL.revokeObjectURL(cropping.url);
    setCropping(null);
  };

  const upload = (image: File) => {
    closeCropper();
    setStatus('uploading');
    return trackUpload(async () => {
      const send = () =>
        uploadImage(image, {
          kind: 'headshot',
          labels: {
            show: performanceName.slice(0, 200),
            originalFilename: name.slice(0, 200),
          },
        });
      try {
        // Tried twice, so one dropped request on a phone doesn't lose the crop.
        // Uploads are named by their contents, so a retry never makes a duplicate.
        onUpload(
          await send().catch((uploadError) => {
            if (uploadError instanceof ImageTooLargeError) throw uploadError;
            return send();
          }),
        );
      } catch (uploadError) {
        console.error('Headshot upload failed:', uploadError);
        setError(
          uploadError instanceof ImageTooLargeError
            ? uploadError.message
            : 'The headshot could not be uploaded. Please try again.',
        );
      } finally {
        setStatus('idle');
      }
    });
  };

  const label = hasHeadshot ? 'Replace headshot' : 'Add headshot';

  return (
    <>
      <PhotoButtons
        label={label}
        ariaLabel={`${label} for ${name}`}
        variant="ghost"
        // Every cast member has this, and a phone's photo picker usually offers the camera too
        hasCameraButton={false}
        disabled={disabled}
        loading={status !== 'idle'}
        onPick={handlePick}
      />
      {error && (
        <p className={styles.headshotError} role="alert">
          {error}
        </p>
      )}
      {cropping && (
        <ImageCropper
          title={`Crop headshot for ${name}`}
          photo={cropping.photo}
          imageUrl={cropping.url}
          initialShape={DEFAULT_CROP_SHAPE}
          onCrop={async (shape: CropShape) => {
            // Only cropping is waited for here, since the cropper reports any error as a failed crop
            const image = await cropImage(cropping.photo, shape);
            void upload(image);
          }}
          onSkip={() => void upload(cropping.photo)}
          onCancel={closeCropper}
          // Cloudinary can convert formats this browser can't show, such as HEIC
          onUnreadable={() => void upload(cropping.photo)}
        />
      )}
    </>
  );
}
