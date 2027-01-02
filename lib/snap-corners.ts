import type { Point } from '@/types/image';

/** One brightness value (0-255) per pixel, row by row */
export interface GrayImage {
  width: number;
  height: number;
  data: Uint8Array | Uint8ClampedArray;
}

export type Corners = readonly [Point, Point, Point, Point];

export interface SnapOptions {
  /** How far from each rough side to look for the border, as a fraction of the picture's size across it */
  searchFraction?: number;
  /** How much brighter (0-255) the page must be than the border for a side to count as found */
  minContrast?: number;
}

export interface SnapResult {
  /** As fractions of the image, in the order given */
  corners: [Point, Point, Point, Point];
  /** How many of the four sides were moved onto a printed edge, rather than kept as given */
  snappedSides: number;
}

// Scored against hand-placed corners: wide enough for a rough first pass, narrow enough to miss
// neighboring pictures, which a range of 0.15 started to catch. See `pnpm ai:eval --snap`.
const DEFAULT_SEARCH_FRACTION = 0.1;
const DEFAULT_MIN_CONTRAST = 25;
/** How far either side of a candidate edge to compare brightness, in pixels: near and a little further */
const EDGE_GAPS_PX = [1, 2];
/** The part of each side to measure, leaving out its ends, where neighboring sides and corners interfere */
const SIDE_START = 0.12;
const SIDE_END = 0.88;

interface Line {
  from: Point;
  to: Point;
}

/**
 * Converts RGBA pixels (as in canvas ImageData) to brightness for `snapCorners`, averaging each
 * pixel with its neighbors so the halftone dots of print don't read as edges.
 */
export function toGrayImage(rgba: ArrayLike<number>, width: number, height: number): GrayImage {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2];
  }
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let total = 0;
      let count = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = y + dy;
        if (row < 0 || row >= height) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const col = x + dx;
          if (col < 0 || col >= width) continue;
          total += gray[row * width + col];
          count++;
        }
      }
      data[y * width + x] = Math.round(total / count);
    }
  }
  return { width, height, data };
}

/**
 * Moves a picture's rough corners onto its printed edge: for each side, finds the nearby line where
 * the light page meets the darker picture or its border, then intersects neighboring sides.
 *
 * Comparing the page just outside a candidate edge with the picture just inside it, rather than
 * looking for dark lines, means the edge chosen is where the page ends: a neighboring picture or a
 * caption beyond the side is darker outside than inside, so it never wins. A side with no clear
 * edge, such as a picture without a border on a page of the same shade, keeps the rough side.
 *
 * `corners` are fractions of the image, in order around the picture: top left, top right,
 * bottom right, bottom left. Make `image` with `toGrayImage`.
 */
export function snapCorners(
  image: GrayImage,
  corners: Corners,
  {
    searchFraction = DEFAULT_SEARCH_FRACTION,
    minContrast = DEFAULT_MIN_CONTRAST,
  }: SnapOptions = {},
): SnapResult {
  const px = corners.map(({ x, y }) => ({ x: x * image.width, y: y * image.height }));
  const center = {
    x: px.reduce((sum, p) => sum + p.x, 0) / 4,
    y: px.reduce((sum, p) => sum + p.y, 0) / 4,
  };

  let snappedSides = 0;
  const sides = px.map((from, i): Line => {
    const to = px[(i + 1) % 4];
    // The picture's size across this side: the average length of the two sides next to it
    const across =
      (distance(px[(i + 1) % 4], px[(i + 2) % 4]) + distance(px[(i + 3) % 4], from)) / 2;
    const found = findEdge(
      image,
      { from, to },
      center,
      Math.max(4, Math.round(searchFraction * across)),
      minContrast,
    );
    if (found) snappedSides++;
    return found ?? { from, to };
  });

  const maxMove = Math.max(
    ...px.map((p, i) => distance(p, px[(i + 1) % 4]) * searchFraction * 1.5),
  );
  const snapped = px.map((original, i) => {
    // Corner i is where the side ending at it meets the side starting from it
    const corner = intersect(sides[(i + 3) % 4], sides[i]);
    // Sides that are nearly parallel, or a corner thrown far off, keep the rough corner
    return corner && distance(corner, original) <= maxMove ? corner : original;
  });

  const [tl, tr, br, bl] = snapped.map(({ x, y }) => ({
    x: clamp01(x / image.width),
    y: clamp01(y / image.height),
  }));
  return { corners: [tl, tr, br, bl], snappedSides };
}

/**
 * The line near `side` with the strongest step from a lighter outside to a darker inside, moving
 * each end along the side's outward normal by up to `range` pixels, so a tilt is found too.
 * Null if no line is clear enough.
 */
function findEdge(
  image: GrayImage,
  side: Line,
  center: Point,
  range: number,
  minContrast: number,
): Line | null {
  const length = distance(side.from, side.to);
  if (length < 1) return null;
  const direction = {
    x: (side.to.x - side.from.x) / length,
    y: (side.to.y - side.from.y) / length,
  };
  let normal = { x: -direction.y, y: direction.x };
  const middle = { x: (side.from.x + side.to.x) / 2, y: (side.from.y + side.to.y) / 2 };
  if (normal.x * (middle.x - center.x) + normal.y * (middle.y - center.y) < 0) {
    normal = { x: -normal.x, y: -normal.y };
  }
  const shifted = (a: number, b: number): Line => ({
    from: { x: side.from.x + normal.x * a, y: side.from.y + normal.y * a },
    to: { x: side.to.x + normal.x * b, y: side.to.y + normal.y * b },
  });

  // Coarse steps across the whole range, then single pixels around the best
  const step = Math.max(1, Math.floor(range / 12));
  let best = { a: 0, b: 0, score: -Infinity };
  for (let a = -range; a <= range; a += step) {
    for (let b = -range; b <= range; b += step) {
      const score = edgeContrast(image, shifted(a, b), normal, 40);
      if (score > best.score) best = { a, b, score };
    }
  }
  const coarse = best;
  const fine: { a: number; b: number; score: number }[] = [];
  for (let a = coarse.a - step; a <= coarse.a + step; a++) {
    for (let b = coarse.b - step; b <= coarse.b + step; b++) {
      fine.push({ a, b, score: edgeContrast(image, shifted(a, b), normal, 80) });
    }
  }
  const top = Math.max(...fine.map(({ score }) => score));
  if (top < minContrast) return null;
  // A sharp edge scores the same over a pixel or two either side of it, so take the middle of
  // those, rather than whichever was tried first
  const tied = fine.filter(({ score }) => score >= top * 0.98);
  const average = (pick: (c: { a: number; b: number }) => number) =>
    tied.reduce((sum, c) => sum + pick(c), 0) / tied.length;
  return shifted(
    average((c) => c.a),
    average((c) => c.b),
  );
}

/** The average of how much brighter the image is just outside `line` than just inside it */
function edgeContrast(image: GrayImage, line: Line, outward: Point, samples: number): number {
  let total = 0;
  let counted = 0;
  for (let k = 0; k < samples; k++) {
    const t = SIDE_START + ((SIDE_END - SIDE_START) * k) / (samples - 1);
    const x = line.from.x + (line.to.x - line.from.x) * t;
    const y = line.from.y + (line.to.y - line.from.y) * t;
    for (const gap of EDGE_GAPS_PX) {
      const outside = brightness(image, x + outward.x * gap, y + outward.y * gap);
      const inside = brightness(image, x - outward.x * gap, y - outward.y * gap);
      if (outside === null || inside === null) continue;
      total += outside - inside;
      counted++;
    }
  }
  // Mostly off the image: never the edge
  return counted > (samples * EDGE_GAPS_PX.length) / 2 ? total / counted : -Infinity;
}

/** Brightness between pixels, blended from the four around the point. Null off the image. */
function brightness({ width, height, data }: GrayImage, x: number, y: number): number | null {
  if (x < 0 || y < 0 || x > width - 1 || y > height - 1) return null;
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const x1 = Math.min(x0 + 1, width - 1);
  const y1 = Math.min(y0 + 1, height - 1);
  const fx = x - x0;
  const fy = y - y0;
  const top = data[y0 * width + x0] * (1 - fx) + data[y0 * width + x1] * fx;
  const bottom = data[y1 * width + x0] * (1 - fx) + data[y1 * width + x1] * fx;
  return top * (1 - fy) + bottom * fy;
}

function intersect(a: Line, b: Line): Point | null {
  const d1 = { x: a.to.x - a.from.x, y: a.to.y - a.from.y };
  const d2 = { x: b.to.x - b.from.x, y: b.to.y - b.from.y };
  const cross = d1.x * d2.y - d1.y * d2.x;
  if (Math.abs(cross) < 1e-6) return null;
  const t = ((b.from.x - a.from.x) * d2.y - (b.from.y - a.from.y) * d2.x) / cross;
  return { x: a.from.x + d1.x * t, y: a.from.y + d1.y * t };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const clamp01 = (n: number) => Math.min(Math.max(n, 0), 1);
