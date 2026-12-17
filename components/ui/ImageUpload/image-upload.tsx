'use client';

import { useCallback, useId, useRef, useState } from 'react';
import Image from 'next/image';
import {
  Camera as CameraIcon,
  Crop as CropIcon,
  ImagePlus as ImagePlusIcon,
} from 'lucide-react';
import Button from '@/components/ui/Button/button';
import ImageCropper from '@/components/ui/ImageCropper/image-cropper';
import { type CropShape, cropImage, DEFAULT_CROP_SHAPE } from '@/lib/crop-image';
import imageLoader from '@/lib/image-loader';
import { copyToMemory } from '@/lib/read-file';
import styles from './image-upload.module.css';

/** A newly chosen file, the URL of a saved image, or null for no image */
export type ImageUploadValue = File | string | null;

/** A photo open in the cropper */
interface CropSession {
  original: File;
  /** An object URL for `original`, revoked when the cropper closes */
  url: string;
  shape: CropShape;
}

/** How the current value was made, so its crop can be adjusted from the original photo */
interface CropSource {
  original: File;
  shape: CropShape;
  result: File;
}

interface ImageUploadProps {
  label: string;
  value: ImageUploadValue;
  onChange: (value: ImageUploadValue) => void;
  error?: string | null;
  disabled?: boolean;
}

/**
 * Picks an image, offers to crop it, and previews it. Doesn't upload anything: the parent does that when it's ready.
 * Touch devices also get a button that opens the camera.
 */
export default function ImageUpload({
  label,
  value,
  onChange,
  error,
  disabled = false,
}: ImageUploadProps) {
  const labelId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [cropSession, setCropSession] = useState<CropSession | null>(null);
  const [cropSource, setCropSource] = useState<CropSource | null>(null);
  const [isLoadingSaved, setIsLoadingSaved] = useState(false);
  const [isReadingFile, setIsReadingFile] = useState(false);
  const isDisabled = disabled || isLoadingSaved || isReadingFile;

  // The parent can change the value too, which leaves `cropSource` out of date
  const currentSource = cropSource?.result === value ? cropSource : null;

  const openCropper = (original: File, shape: CropShape = DEFAULT_CROP_SHAPE) => {
    setCropSession({ original, shape, url: URL.createObjectURL(original) });
  };

  const closeCropper = () => {
    if (cropSession) URL.revokeObjectURL(cropSession.url);
    setCropSession(null);
  };

  const finishCropping = (source: CropSource) => {
    setCropSource(source);
    onChange(source.result);
    closeCropper();
  };

  const handleCropSaved = async (savedUrl: string) => {
    setFileError(null);
    setIsLoadingSaved(true);
    try {
      // Through the loader so the browser gets a format it can read, whatever was uploaded
      const response = await fetch(
        imageLoader({ src: savedUrl, width: 2000, quality: 90 }),
      );
      if (!response.ok) {
        throw new Error(`Loading the image failed (${response.status})`);
      }
      const blob = await response.blob();
      openCropper(new File([blob], 'saved-photo', { type: blob.type }));
    } catch (loadError) {
      console.error('Could not load the saved photo to crop:', loadError);
      setFileError('Could not open the saved photo. Please try again.');
    } finally {
      setIsLoadingSaved(false);
    }
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;

    setFileError(null);
    setIsReadingFile(true);
    try {
      if (!file.type.startsWith('image/')) {
        setFileError('Please choose an image');
        return;
      }
      openCropper(await copyToMemory(file));
    } catch (readError) {
      console.error('Could not read the chosen photo:', readError);
      setFileError(
        'Your device didn’t let us read that photo. Please choose it again, or try another one.',
      );
    } finally {
      // Otherwise choosing the same file again, after removing it, wouldn't fire a change event.
      // Waits until the file is read, in case clearing the input ends the browser's access to it.
      input.value = '';
      setIsReadingFile(false);
    }
  };

  const handleRemove = () => {
    setFileError(null);
    onChange(null);
  };

  const message = fileError ?? error;

  return (
    <div className={styles.imageUpload} role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.label}>
        {label}
      </span>

      {value instanceof File && <FilePreview file={value} />}
      {typeof value === 'string' && (
        <Image
          className={styles.preview}
          src={value}
          alt={`Current ${label.toLowerCase()}`}
          width={240}
          height={320}
          loading="eager"
        />
      )}

      {/* Unnamed, so the files aren't included when the surrounding form is submitted */}
      <input
        ref={fileInputRef}
        type="file"
        accept="image/*"
        hidden
        onChange={handleFile}
      />
      {/* `capture` opens the camera directly. It's a separate input because some Android
          browsers offer only the photo library without it, and only the camera with it. */}
      <input
        ref={cameraInputRef}
        type="file"
        accept="image/*"
        capture="environment"
        hidden
        onChange={handleFile}
      />

      <div className={styles.actions}>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          className={styles.cameraButton}
          disabled={isDisabled}
          onClick={() => cameraInputRef.current?.click()}
        >
          <CameraIcon size={16} aria-hidden /> Take photo
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={isDisabled}
          loading={isReadingFile}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlusIcon size={16} aria-hidden />{' '}
          {value ? 'Replace photo' : 'Choose photo'}
        </Button>
        {typeof value === 'string' && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isDisabled}
            loading={isLoadingSaved}
            onClick={() => handleCropSaved(value)}
          >
            <CropIcon size={16} aria-hidden /> Crop photo
          </Button>
        )}
        {currentSource && (
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={isDisabled}
            onClick={() =>
              openCropper(currentSource.original, currentSource.shape)
            }
          >
            <CropIcon size={16} aria-hidden /> Adjust crop
          </Button>
        )}
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isDisabled}
            onClick={handleRemove}
          >
            Remove photo
          </Button>
        )}
      </div>

      {message && (
        <span className={styles.errorMessage} role="alert">
          {message}
        </span>
      )}

      {cropSession && (
        <ImageCropper
          photo={cropSession.original}
          imageUrl={cropSession.url}
          initialShape={cropSession.shape}
          onCrop={async (shape) => {
            const { original } = cropSession;
            const result = await cropImage(original, shape);
            finishCropping({ original, shape, result });
          }}
          onSkip={() =>
            finishCropping({
              original: cropSession.original,
              shape: DEFAULT_CROP_SHAPE,
              result: cropSession.original,
            })
          }
          onCancel={closeCropper}
          onUnreadable={() => {
            // It can still be uploaded whole: see FilePreview
            onChange(cropSession.original);
            closeCropper();
          }}
        />
      )}
    </div>
  );
}

function FilePreview({ file }: { file: File }) {
  // Track the file that failed rather than a boolean, so a new file gets a fresh attempt
  const [failedFile, setFailedFile] = useState<File | null>(null);

  // Sets `src` here rather than in JSX so each object URL is revoked along with its <img>
  const showFile = useCallback(
    (img: HTMLImageElement | null) => {
      if (!img) return;
      const url = URL.createObjectURL(file);
      img.src = url;
      return () => URL.revokeObjectURL(url);
    },
    [file],
  );

  // Some browsers can't display every format a phone can save, such as HEIC.
  // The upload still works, because Cloudinary converts the image.
  if (failedFile === file) {
    return (
      <p className={styles.noPreview}>{file.name} (preview not available)</p>
    );
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element -- a local file has nothing to optimize
    <img
      ref={showFile}
      className={styles.preview}
      alt="Selected photo"
      onError={() => setFailedFile(file)}
    />
  );
}
