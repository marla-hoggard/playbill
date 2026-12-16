import { describe, expect, it } from 'vitest';
import imageLoader from './image-loader';

const base = 'https://res.cloudinary.com/demo/image/upload';

describe('imageLoader', () => {
  it('asks Cloudinary for a resized image', () => {
    expect(
      imageLoader({ src: `${base}/v1/playbill/covers/abc.jpg`, width: 640 }),
    ).toBe(
      `${base}/c_limit,w_640,f_auto,q_auto/v1/playbill/covers/abc.jpg`,
    );
  });

  it('leaves images from other hosts alone', () => {
    const src = 'https://example.com/cover.jpg';

    expect(imageLoader({ src, width: 640 })).toBe(src);
  });
});
