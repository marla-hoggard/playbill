'use client';

import { useState } from 'react';
import Button from '@/components/ui/Button/button';

/**
 * Opens or closes every bio in the cast list. Each bio is a native <details>,
 * which opens on its own without JavaScript, so this sets them directly in the section it's in.
 */
export default function ToggleBios() {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      onClick={(event) => {
        event.currentTarget
          .closest('section')
          ?.querySelectorAll('details')
          .forEach((bio) => {
            bio.open = !isOpen;
          });
        setIsOpen(!isOpen);
      }}
    >
      {isOpen ? 'Close all bios' : 'Open all bios'}
    </Button>
  );
}
