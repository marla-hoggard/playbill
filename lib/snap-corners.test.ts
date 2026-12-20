import { describe, expect, it } from 'vitest';
import { type Corners, type GrayImage, snapCorners, toGrayImage } from '@/lib/snap-corners';
import type { Point } from '@/types/image';

const SIZE = 400;
const PAGE = 220;

/** A tilted picture's outer corners, in pixels: top left, top right, bottom right, bottom left */
const angle = (3 * Math.PI) / 180;
const rotate = ({ x, y }: Point): Point => ({
  x: 200 + (x - 200) * Math.cos(angle) - (y - 200) * Math.sin(angle),
  y: 200 + (x - 200) * Math.sin(angle) + (y - 200) * Math.cos(angle),
});
const PICTURE = [
  { x: 120, y: 100 },
  { x: 280, y: 100 },
  { x: 280, y: 300 },
  { x: 120, y: 300 },
].map(rotate);

/** Whether a point is inside a convex outline, given in order around it */
function isInside(point: Point, outline: Point[]): boolean {
  return outline.every((a, i) => {
    const b = outline[(i + 1) % outline.length];
    return (b.x - a.x) * (point.y - a.y) - (b.y - a.y) * (point.x - a.x) >= 0;
  });
}

/** Shrinks an outline toward its middle by `by` pixels, roughly, for drawing a border inside it */
function shrink(outline: Point[], by: number): Point[] {
  const cx = outline.reduce((s, p) => s + p.x, 0) / outline.length;
  const cy = outline.reduce((s, p) => s + p.y, 0) / outline.length;
  return outline.map(({ x, y }) => {
    const d = Math.hypot(x - cx, y - cy);
    return { x: x - ((x - cx) / d) * by * Math.SQRT2, y: y - ((y - cy) / d) * by * Math.SQRT2 };
  });
}

/** A page with the picture drawn on it: a dark border, then the photo's shade inside */
function drawPage({ border, photo }: { border: number | null; photo: number }): GrayImage {
  const data = new Uint8Array(SIZE * SIZE).fill(PAGE);
  const inner = shrink(PICTURE, 3);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const point = { x: x + 0.5, y: y + 0.5 };
      if (!isInside(point, PICTURE)) continue;
      data[y * SIZE + x] = border !== null && !isInside(point, inner) ? border : photo;
    }
  }
  return { width: SIZE, height: SIZE, data };
}

const toFractions = (points: Point[]): Corners => {
  const [a, b, c, d] = points.map(({ x, y }) => ({ x: x / SIZE, y: y / SIZE }));
  return [a, b, c, d];
};
/** The picture's corners, each moved a few pixels the way an AI's rough answer would be */
const ROUGH = toFractions(
  PICTURE.map(({ x, y }, i) => ({ x: x + [7, -6, 5, -8][i], y: y + [-6, 8, -7, 5][i] })),
);

const errorsInPixels = (corners: Corners) =>
  corners.map(({ x, y }, i) => Math.hypot(x * SIZE - PICTURE[i].x, y * SIZE - PICTURE[i].y));

describe('snapCorners', () => {
  it('moves rough corners onto a tilted picture’s printed border', () => {
    const { corners, snappedSides } = snapCorners(drawPage({ border: 30, photo: 140 }), ROUGH);

    expect(snappedSides).toBe(4);
    for (const error of errorsInPixels(corners)) expect(error).toBeLessThan(1.5);
  });

  it('finds the page’s edge even when the photo inside is as dark as the border', () => {
    const { corners } = snapCorners(drawPage({ border: 30, photo: 30 }), ROUGH);

    for (const error of errorsInPixels(corners)) expect(error).toBeLessThan(1.5);
  });

  it('keeps the rough corners when there’s no edge to find', () => {
    const { corners, snappedSides } = snapCorners(drawPage({ border: null, photo: PAGE }), ROUGH);

    expect(snappedSides).toBe(0);
    corners.forEach(({ x, y }, i) => {
      expect(x).toBeCloseTo(ROUGH[i].x, 9);
      expect(y).toBeCloseTo(ROUGH[i].y, 9);
    });
  });

  it('isn’t pulled toward a dark caption beyond a side', () => {
    const page = drawPage({ border: 30, photo: 140 });
    // A dark bar under the picture, where a printed name would be
    for (let y = 318; y < 328; y++) {
      for (let x = 130; x < 270; x++) page.data[y * SIZE + x] = 20;
    }

    const { corners } = snapCorners(page, ROUGH);

    for (const error of errorsInPixels(corners)) expect(error).toBeLessThan(1.5);
  });
});

describe('toGrayImage', () => {
  it('weighs color by how bright it looks, and averages each pixel with its neighbors', () => {
    // 3 × 1: white, pure green, black
    const rgba = [255, 255, 255, 255, 0, 255, 0, 255, 0, 0, 0, 255];

    const { width, height, data } = toGrayImage(rgba, 3, 1);

    expect({ width, height }).toEqual({ width: 3, height: 1 });
    const green = 0.587 * 255;
    expect([...data]).toEqual([
      Math.round((255 + green) / 2),
      Math.round((255 + green) / 3),
      Math.round(green / 2),
    ]);
  });
});
