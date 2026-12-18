import type { CropShape } from '@/lib/crop-image';

/** One headshot being reviewed: its outline on the page, and the image cropped with it */
export interface ReviewHeadshot {
  key: string;
  name: string;
  shape: CropShape;
  /** Null if the outline can't be cropped, until it's adjusted */
  image: File | null;
  /** The headshot with some of the page around it, to see where the crop's edges fall */
  context: File | null;
}
