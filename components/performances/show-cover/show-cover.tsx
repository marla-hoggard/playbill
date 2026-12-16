import { Theater as TheaterIcon } from 'lucide-react';
import PortraitImage, {
  type PortraitImageProps,
} from '@/components/ui/PortraitImage/portrait-image';

/** A thumbnail of a show's playbill cover. Falls back to a theater icon. */
export function ShowCover(props: Omit<PortraitImageProps, 'fallback'>) {
  return (
    <PortraitImage
      {...props}
      fallback={<TheaterIcon size={24} aria-hidden />}
    />
  );
}
