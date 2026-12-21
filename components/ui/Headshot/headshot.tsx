import PortraitImage, {
  type PortraitImageProps,
} from '@/components/ui/PortraitImage/portrait-image';

function getInitials(name: string): string {
  const words = name.trim().split(/\s+/);
  const first = words[0];
  const last = words.length > 1 ? words[words.length - 1] : '';
  return [first, last]
    .map((word) => Array.from(word)[0] ?? '')
    .join('')
    .toUpperCase();
}

interface HeadshotProps extends Omit<PortraitImageProps, 'alt' | 'fallback' | 'fitFrame'> {
  /** The performer's name: the default accessible label, and the source of the initials fallback */
  name: string;
  /**
   * The accessible label; defaults to `name`. Pass `""` when the name is already
   * visible beside the headshot, to hide it from assistive tech so the name isn't announced twice.
   */
  alt?: string;
}

/**
 * A performer's playbill headshot. Falls back to their initials.
 *
 * Never cropped for display: headshots are already cropped to the printed photo's edges, and the
 * user has checked them, so any more would cut off part of the picture.
 */
export default function Headshot({ name, alt = name, ...props }: HeadshotProps) {
  return <PortraitImage {...props} alt={alt} fallback={getInitials(name)} />;
}
