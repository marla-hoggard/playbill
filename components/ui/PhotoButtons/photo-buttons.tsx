'use client';

import { useRef } from 'react';
import { Camera as CameraIcon, ImagePlus as ImagePlusIcon } from 'lucide-react';
import Button from '@/components/ui/Button/button';
import styles from './photo-buttons.module.css';

interface PhotoButtonsProps {
  /** For the button that opens the photo library or file picker */
  label: string;
  variant?: 'primary' | 'secondary';
  disabled?: boolean;
  loading?: boolean;
  /** Settles once the file has been read, which can fail after the input is cleared */
  onPick: (file: File) => Promise<void>;
}

/** Picks a photo, with a second button that opens the camera on touch devices */
export default function PhotoButtons({
  label,
  variant = 'secondary',
  disabled = false,
  loading = false,
  onPick,
}: PhotoButtonsProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    try {
      await onPick(file);
    } finally {
      // Otherwise choosing the same file again wouldn't fire a change event.
      // Waits until the file is read, in case clearing the input ends the browser's access to it.
      input.value = '';
    }
  };

  return (
    <div className={styles.photoButtons}>
      {/* Unnamed, so the files aren't included when a surrounding form is submitted */}
      <input ref={fileInputRef} type="file" accept="image/*" hidden onChange={handleFile} />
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
        variant={variant}
        size="sm"
        disabled={disabled}
        loading={loading}
        onClick={() => fileInputRef.current?.click()}
      >
        <ImagePlusIcon size={16} aria-hidden /> {label}
      </Button>
    </div>
  );
}
