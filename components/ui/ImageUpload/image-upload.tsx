'use client';

import { useCallback, useId, useRef, useState } from 'react';
import Image from 'next/image';
import { Camera as CameraIcon, ImagePlus as ImagePlusIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import styles from './image-upload.module.css';

/** A newly chosen file, the URL of a saved image, or null for no image */
export type ImageUploadValue = File | string | null;

interface ImageUploadProps {
  label: string;
  value: ImageUploadValue;
  onChange: (value: ImageUploadValue) => void;
  error?: string | null;
  disabled?: boolean;
}

/**
 * Picks an image and previews it. Doesn't upload anything: the parent does that when it's ready.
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

  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Otherwise choosing the same file again, after removing it, wouldn't fire a change event
    event.target.value = '';
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      setFileError('Please choose an image');
      return;
    }
    setFileError(null);
    onChange(file);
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
          disabled={disabled}
          onClick={() => cameraInputRef.current?.click()}
        >
          <CameraIcon size={16} aria-hidden /> Take photo
        </Button>
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => fileInputRef.current?.click()}
        >
          <ImagePlusIcon size={16} aria-hidden />{' '}
          {value ? 'Replace photo' : 'Choose photo'}
        </Button>
        {value && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={disabled}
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
