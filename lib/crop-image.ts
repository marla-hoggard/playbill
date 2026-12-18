import {
  canvasToJpeg,
  drawToCanvas,
  fitWithin,
  getContext,
  MAX_EDGE_PX,
} from '@/lib/resize-image';
import type { CropShape, CurvePoint, Point } from '@/types/image';

// Defined with the other image types, so saved shapes can be checked
export type { CropShape, CurvePoint, Point };

interface Size {
  width: number;
  height: number;
}

type FourPoints = readonly [Point, Point, Point, Point];

/** The point being moved, or the whole outline. Indexes match the order in CropShape. */
export type CropTarget =
  | { type: 'corner'; index: number }
  | { type: 'curve'; side: number; index: number }
  | { type: 'whole' };

const createStraightCurve = (...positions: number[]): CurvePoint[] =>
  positions.map((position) => ({ position, offset: { x: 0, y: 0 } }));

export const DEFAULT_CROP_SHAPE: CropShape = {
  corners: [
    { x: 0.08, y: 0.08 },
    { x: 0.92, y: 0.08 },
    { x: 0.92, y: 0.92 },
    { x: 0.08, y: 0.92 },
  ],
  // The first point starts near the left, where the spine of a playbill is
  curves: [
    createStraightCurve(0.2, 0.6),
    createStraightCurve(0.5),
    createStraightCurve(0.2, 0.6),
    createStraightCurve(0.5),
  ],
  rotation: 0,
};

/**
 * An outline with straight sides through four corners, such as the AI finds for a headshot.
 * Its curve points are in the same places as the default shape's, so they can be dragged to bend it.
 */
export function createStraightShape(corners: CropShape['corners']): CropShape {
  return { corners, curves: DEFAULT_CROP_SHAPE.curves, rotation: 0 };
}

/**
 * Moves each side of the outline inward by a fraction of the finished rectangle, following its
 * perspective and curves. Trims a sliver of the page that an outline slightly too large would
 * include, at the cost of the same sliver of the picture when it's exact. A negative fraction
 * moves the sides outward instead, to show what's around the outline.
 */
export function insetShape(shape: CropShape, fraction: number): CropShape {
  const toPhoto = createShapeMap(shape);
  const near = fraction;
  const far = 1 - fraction;
  return {
    corners: [
      toPhoto({ x: near, y: near }),
      toPhoto({ x: far, y: near }),
      toPhoto({ x: far, y: far }),
      toPhoto({ x: near, y: far }),
    ],
    // The new corners already account for the curves, which stay only to be adjusted by hand
    curves: DEFAULT_CROP_SHAPE.curves,
    rotation: shape.rotation,
  };
}

/** A rectangle within a photo, as fractions of its width and height */
export interface Region {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The part of the photo around the shape, with `padding` (a fraction of the shape's size) on every
 * side, within the photo. Lets something small, like one headshot on a page, be adjusted close up.
 */
export function getRegionAround(shape: CropShape, padding: number): Region {
  const outline = getOutline(shape);
  const xs = outline.map(({ x }) => x);
  const ys = outline.map(({ y }) => y);
  const padX = (Math.max(...xs) - Math.min(...xs)) * padding;
  const padY = (Math.max(...ys) - Math.min(...ys)) * padding;
  const left = clamp(Math.min(...xs) - padX, 0, 1);
  const top = clamp(Math.min(...ys) - padY, 0, 1);
  return {
    left,
    top,
    width: clamp(Math.max(...xs) + padX, 0, 1) - left,
    height: clamp(Math.max(...ys) + padY, 0, 1) - top,
  };
}

/** Moves a shape from the whole photo into a region of it, or back again with `toPhoto` */
function convertShape(
  { corners, curves, rotation }: CropShape,
  convertPoint: (p: Point) => Point,
  convertOffset: (p: Point) => Point,
): CropShape {
  const [a, b, c, d] = corners.map(convertPoint);
  const convertCurve = (curve: CurvePoint[]) =>
    curve.map(({ position, offset }) => ({ position, offset: convertOffset(offset) }));
  const [top, right, bottom, left] = curves.map(convertCurve);
  return { corners: [a, b, c, d], curves: [top, right, bottom, left], rotation };
}

export function shapeInRegion(shape: CropShape, region: Region): CropShape {
  return convertShape(
    shape,
    ({ x, y }) => ({ x: (x - region.left) / region.width, y: (y - region.top) / region.height }),
    ({ x, y }) => ({ x: x / region.width, y: y / region.height }),
  );
}

export function shapeInPhoto(shape: CropShape, region: Region): CropShape {
  return convertShape(
    shape,
    ({ x, y }) => ({ x: region.left + x * region.width, y: region.top + y * region.height }),
    ({ x, y }) => ({ x: x * region.width, y: y * region.height }),
  );
}

/**
 * The outline grown by `margin` on every side, and where the original outline sits within the
 * image cropped with it, as fractions. Shows a crop in the context of the page around it.
 */
export function getShapeWithMargin(shape: CropShape, margin: number) {
  return { shape: insetShape(shape, -margin), frame: getMarginFrame(margin) };
}

/** Where an outline sits within the image cropped with `margin` around it, the same for any shape */
export function getMarginFrame(margin: number) {
  const size = 1 + 2 * margin;
  return { left: margin / size, top: margin / size, width: 1 / size, height: 1 / size };
}

export const MAX_ROTATION = 10;

/** Larger than the final image so detail survives straightening, but within iOS canvas limits */
const SOURCE_MAX_EDGE_PX = 3000;
/** High because the image is compressed again when it's uploaded */
const CROP_JPEG_QUALITY = 0.95;
/** Keeps the corners from getting too close to a straight line, or to each other */
const MIN_CORNER_CROSS_PRODUCT = 0.003;
const VALIDITY_GRID_SIZE = 16;
const OUTLINE_STEPS_PER_SIDE = 32;
/** Keeps curve points apart from each other and from the corners */
const MIN_CURVE_POINT_GAP = 0.04;
const CURVE_TABLE_SIZE = 512;

// Positions in the finished rectangle, in the same order as `corners`
const CORNER_POSITIONS: FourPoints = [
  { x: 0, y: 0 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
];
/** The corners each side runs between, in the same order as `curves` */
const SIDE_CORNERS = [
  [0, 1],
  [1, 2],
  [3, 2],
  [0, 3],
] as const;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function crossProduct(a: Point, b: Point, c: Point): number {
  return (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
}

function replacePoint(
  points: FourPoints,
  index: number,
  point: Point,
): FourPoints {
  const [a, b, c, d] = points;
  return [
    index === 0 ? point : a,
    index === 1 ? point : b,
    index === 2 ? point : c,
    index === 3 ? point : d,
  ];
}

/**
 * Returns a smooth curve through the points, which must be in order of x.
 *
 * This is monotone cubic interpolation (Fritsch and Butland, 1984). Unlike an ordinary spline it
 * never swings past the points, so a sharp curl at one end doesn't cause ripples along the rest.
 */
function createSmoothCurve(points: Point[]): (x: number) => number {
  const segments = points.slice(1).map((end, i) => {
    const start = points[i];
    const width = end.x - start.x;
    return { start, end, width, slope: (end.y - start.y) / width };
  });

  // The slope at each end, from the two segments nearest to it
  const getEndTangent = (index: number, neighborIndex: number) => {
    const segment = segments[index];
    const neighbor = segments[neighborIndex] ?? segment;
    const tangent =
      ((2 * segment.width + neighbor.width) * segment.slope -
        segment.width * neighbor.slope) /
      (segment.width + neighbor.width);
    if (tangent * segment.slope <= 0) return 0;
    const limit = 3 * Math.abs(segment.slope);
    return segment.slope * neighbor.slope <= 0
      ? clamp(tangent, -limit, limit)
      : tangent;
  };

  const last = segments.length - 1;
  const tangents = points.map((_, i) => {
    if (i === 0) return getEndTangent(0, 1);
    if (i > last) return getEndTangent(last, last - 1);
    const before = segments[i - 1];
    const after = segments[i];
    if (before.slope * after.slope <= 0) return 0;
    const beforeWeight = 2 * after.width + before.width;
    const afterWeight = after.width + 2 * before.width;
    return (
      (beforeWeight + afterWeight) /
      (beforeWeight / before.slope + afterWeight / after.slope)
    );
  });

  return (x) => {
    const next = segments.findIndex(({ end }) => x <= end.x);
    const i = next === -1 ? last : next;
    const { start, end, width } = segments[i];
    const t = (x - start.x) / width;
    return (
      start.y * (1 + 2 * t) * (1 - t) ** 2 +
      width * tangents[i] * t * (1 - t) ** 2 +
      end.y * t * t * (3 - 2 * t) +
      width * tangents[i + 1] * t * t * (t - 1)
    );
  };
}

/** Looks up how far a side is from straight. Precalculated, because it's needed for every pixel. */
function createCurveTable(curve: CurvePoint[]): {
  x: Float64Array;
  y: Float64Array;
} {
  const createTable = (axis: 'x' | 'y') => {
    const getOffset = createSmoothCurve([
      { x: 0, y: 0 },
      ...curve.map(({ position, offset }) => ({
        x: position,
        y: offset[axis],
      })),
      { x: 1, y: 0 },
    ]);
    return Float64Array.from({ length: CURVE_TABLE_SIZE + 1 }, (_, i) =>
      getOffset(i / CURVE_TABLE_SIZE),
    );
  };
  return { x: createTable('x'), y: createTable('y') };
}

function lookUp(table: Float64Array, position: number): number {
  const exact = clamp(position, 0, 1) * CURVE_TABLE_SIZE;
  const index = Math.min(Math.floor(exact), CURVE_TABLE_SIZE - 1);
  return table[index] + (table[index + 1] - table[index]) * (exact - index);
}

/**
 * The standard square-to-quadrilateral projective mapping (Heckbert, 1989). Unlike stretching the
 * corners evenly, it undoes the perspective of a photo taken at an angle. `getDepth` is the
 * divisor that does so, and is larger for parts of the page that were farther away.
 */
function createPerspective([p0, p1, p2, p3]: FourPoints) {
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const sumX = p0.x - p1.x + p2.x - p3.x;
  const sumY = p0.y - p1.y + p2.y - p3.y;
  const determinant = dx1 * dy2 - dx2 * dy1;
  const g = (sumX * dy2 - dx2 * sumY) / determinant;
  const h = (dx1 * sumY - sumX * dy1) / determinant;

  const a = p1.x - p0.x + g * p1.x;
  const b = p3.x - p0.x + h * p3.x;
  const d = p1.y - p0.y + g * p1.y;
  const e = p3.y - p0.y + h * p3.y;

  const getDepth = ({ x, y }: Point) => g * x + h * y + 1;
  const toPhoto = (position: Point): Point => {
    const { x, y } = position;
    const depth = getDepth(position);
    return {
      x: (a * x + b * y + p0.x) / depth,
      y: (d * x + e * y + p0.y) / depth,
    };
  };
  return { toPhoto, getDepth };
}

/**
 * Returns a function from a position in the flattened rectangle to the matching one in the photo.
 * Each side's curve is added to the perspective, fading out towards the opposite side.
 */
export function createShapeMap({
  corners,
  curves,
}: CropShape): (position: Point) => Point {
  const perspective = createPerspective(corners);
  const [top, right, bottom, left] = curves.map(createCurveTable);

  return (position) => {
    const { x, y } = position;
    const point = perspective.toPhoto(position);
    return {
      x:
        point.x +
        lookUp(top.x, x) * (1 - y) +
        lookUp(bottom.x, x) * y +
        lookUp(left.x, y) * (1 - x) +
        lookUp(right.x, y) * x,
      y:
        point.y +
        lookUp(top.y, x) * (1 - y) +
        lookUp(bottom.y, x) * y +
        lookUp(left.y, y) * (1 - x) +
        lookUp(right.y, y) * x,
    };
  };
}

/** A position along a side of the finished rectangle */
function getSidePosition(side: number, along: number): Point {
  const [startIndex, endIndex] = SIDE_CORNERS[side];
  const start = CORNER_POSITIONS[startIndex];
  const end = CORNER_POSITIONS[endIndex];
  return {
    x: start.x + (end.x - start.x) * along,
    y: start.y + (end.y - start.y) * along,
  };
}

/** Whether the shape can be flattened: its corners are in order, and it doesn't fold over itself */
export function isShapeValid(shape: CropShape): boolean {
  const { corners } = shape;
  const areCornersValid = corners.every(
    (corner, i) =>
      crossProduct(corner, corners[(i + 1) % 4], corners[(i + 2) % 4]) >
      MIN_CORNER_CROSS_PRODUCT,
  );
  if (!areCornersValid) return false;

  const toPhoto = createShapeMap(shape);
  const at = (column: number, row: number) =>
    toPhoto({ x: column / VALIDITY_GRID_SIZE, y: row / VALIDITY_GRID_SIZE });
  for (let row = 0; row < VALIDITY_GRID_SIZE; row++) {
    for (let column = 0; column < VALIDITY_GRID_SIZE; column++) {
      const topLeft = at(column, row);
      const topRight = at(column + 1, row);
      const bottomRight = at(column + 1, row + 1);
      const bottomLeft = at(column, row + 1);
      // A grid square that's flipped or flattened means the shape folds there
      if (
        crossProduct(topLeft, topRight, bottomRight) <= 0 ||
        crossProduct(bottomRight, bottomLeft, topLeft) <= 0
      ) {
        return false;
      }
    }
  }
  return true;
}

/** Where a corner or curve point is in the photo */
export function getTargetPoint(
  { corners, curves }: CropShape,
  target: Exclude<CropTarget, { type: 'whole' }>,
): Point {
  if (target.type === 'corner') return corners[target.index];

  const { position, offset } = curves[target.side][target.index];
  const straight = createPerspective(corners).toPhoto(
    getSidePosition(target.side, position),
  );
  return { x: straight.x + offset.x, y: straight.y + offset.y };
}

/** Points along the edge of the shape in the photo, close enough together to draw its curves */
export function getOutline(shape: CropShape): Point[] {
  const toPhoto = createShapeMap(shape);
  return CORNER_POSITIONS.flatMap((start, i) => {
    const end = CORNER_POSITIONS[(i + 1) % 4];
    return Array.from({ length: OUTLINE_STEPS_PER_SIDE }, (_, step) => {
      const t = step / OUTLINE_STEPS_PER_SIDE;
      return toPhoto({
        x: start.x + (end.x - start.x) * t,
        y: start.y + (end.y - start.y) * t,
      });
    });
  });
}

/** Makes a side pass through a point in the photo */
function moveCurvePoint(
  { corners, curves }: CropShape,
  { side, index }: Extract<CropTarget, { type: 'curve' }>,
  point: Point,
  photo: Size,
): CurvePoint {
  const perspective = createPerspective(corners);
  const [startIndex, endIndex] = SIDE_CORNERS[side];
  const start = corners[startIndex];
  // In pixels, because fractions of a photo that isn't square would distort the angles
  const sideX = (corners[endIndex].x - start.x) * photo.width;
  const sideY = (corners[endIndex].y - start.y) * photo.height;
  const lengthSquared = sideX ** 2 + sideY ** 2;

  // How far along the straight side the point is in the photo, then with perspective undone
  const fraction =
    ((point.x - start.x) * photo.width * sideX +
      (point.y - start.y) * photo.height * sideY) /
    lengthSquared;
  const startDepth = perspective.getDepth(getSidePosition(side, 0));
  const endDepth = perspective.getDepth(getSidePosition(side, 1));
  const along = clamp(fraction, 0, 1);
  const position = clamp(
    (along * startDepth) / (endDepth - along * (endDepth - startDepth)),
    (curves[side][index - 1]?.position ?? 0) + MIN_CURVE_POINT_GAP,
    (curves[side][index + 1]?.position ?? 1) - MIN_CURVE_POINT_GAP,
  );

  // The distance from the straight side, at a right angle to it
  const distance =
    ((point.y - start.y) * photo.height * sideX -
      (point.x - start.x) * photo.width * sideY) /
    lengthSquared;
  return {
    position,
    offset: {
      x: (-distance * sideY) / photo.width,
      y: (distance * sideX) / photo.height,
    },
  };
}

/**
 * Moves a corner, a curve point or the whole shape by a distance, keeping the moved points within
 * the photo. Check the result with `isShapeValid`.
 */
export function adjustShape(
  shape: CropShape,
  target: CropTarget,
  distance: Point,
  photo: Size,
): CropShape {
  const { corners, curves } = shape;

  if (target.type === 'whole') {
    const xs = corners.map(({ x }) => x);
    const ys = corners.map(({ y }) => y);
    const x = clamp(distance.x, -Math.min(...xs), 1 - Math.max(...xs));
    const y = clamp(distance.y, -Math.min(...ys), 1 - Math.max(...ys));
    const move = (point: Point) => ({ x: point.x + x, y: point.y + y });
    const [a, b, c, d] = corners;
    return { ...shape, corners: [move(a), move(b), move(c), move(d)] };
  }

  const point = getTargetPoint(shape, target);
  const moved = {
    x: clamp(point.x + distance.x, 0, 1),
    y: clamp(point.y + distance.y, 0, 1),
  };
  if (target.type === 'corner') {
    return { ...shape, corners: replacePoint(corners, target.index, moved) };
  }

  const movedCurvePoint = moveCurvePoint(shape, target, moved, photo);
  const getCurve = (side: number) =>
    side === target.side
      ? curves[side].with(target.index, movedCurvePoint)
      : curves[side];
  return {
    ...shape,
    curves: [getCurve(0), getCurve(1), getCurve(2), getCurve(3)],
  };
}

/** The size of the finished rectangle: the average distance between each pair of corners */
export function getCroppedSize(
  { corners }: CropShape,
  photo: Size,
  maxEdge = MAX_EDGE_PX,
): Size {
  const distance = (a: Point, b: Point) =>
    Math.hypot((a.x - b.x) * photo.width, (a.y - b.y) * photo.height);
  const [topLeft, topRight, bottomRight, bottomLeft] = corners;

  return fitWithin(
    {
      width:
        (distance(topLeft, topRight) + distance(bottomLeft, bottomRight)) / 2,
      height:
        (distance(topLeft, bottomLeft) + distance(topRight, bottomRight)) / 2,
    },
    maxEdge,
  );
}

/**
 * Returns a function that turns positions around the center of the finished rectangle, zoomed in
 * just enough that the image still reaches every corner.
 */
export function createRotationMap(
  degrees: number,
  { width, height }: Size,
): (position: Point) => Point {
  const radians = (degrees * Math.PI) / 180;
  const sin = Math.sin(radians);
  const cos = Math.cos(radians);
  const zoom =
    cos + Math.max(width / height, height / width) * Math.abs(sin);

  return ({ x, y }) => {
    const fromCenterX = ((x - 0.5) * width) / zoom;
    const fromCenterY = ((y - 0.5) * height) / zoom;
    return {
      x: 0.5 + (fromCenterX * cos + fromCenterY * sin) / width,
      y: 0.5 + (fromCenterY * cos - fromCenterX * sin) / height,
    };
  };
}

export interface Pixels extends Size {
  /** RGBA, as in ImageData */
  data: Uint8ClampedArray;
}

/** Fills `target` with the flattened, turned shape from `source`, blending the nearest pixels */
export function straighten(
  source: Pixels,
  target: Pixels,
  shape: CropShape,
): void {
  const toPhoto = createShapeMap(shape);
  const rotate = createRotationMap(shape.rotation, target);
  const { data } = source;
  let offset = 0;

  for (let row = 0; row < target.height; row++) {
    for (let column = 0; column < target.width; column++) {
      const point = toPhoto(
        rotate({
          x: (column + 0.5) / target.width,
          y: (row + 0.5) / target.height,
        }),
      );
      const x = clamp(point.x * source.width - 0.5, 0, source.width - 1);
      const y = clamp(point.y * source.height - 0.5, 0, source.height - 1);
      const left = Math.floor(x);
      const top = Math.floor(y);
      const xWeight = x - left;
      const yWeight = y - top;
      // Offsets in `data` of the four nearest pixels
      const topLeft = (top * source.width + left) * 4;
      const toRight = left + 1 < source.width ? 4 : 0;
      const toBottom = top + 1 < source.height ? source.width * 4 : 0;

      for (let channel = topLeft; channel < topLeft + 4; channel++) {
        const upper =
          data[channel] * (1 - xWeight) + data[channel + toRight] * xWeight;
        const lower =
          data[channel + toBottom] * (1 - xWeight) +
          data[channel + toBottom + toRight] * xWeight;
        target.data[offset++] = upper * (1 - yWeight) + lower * yWeight;
      }
    }
  }
}

/** Reads a photo's pixels, shrunk to fit within `maxEdge`. Null if this browser can't read it. */
export async function readPixels(
  file: File,
  maxEdge: number,
): Promise<ImageData | null> {
  const canvas = await drawToCanvas(file, maxEdge);
  return (
    canvas &&
    getContext(canvas).getImageData(0, 0, canvas.width, canvas.height)
  );
}

/** Draws the finished image, shrunk to fit within `maxEdge` */
export function drawCropped(
  canvas: HTMLCanvasElement,
  source: ImageData,
  shape: CropShape,
  maxEdge = MAX_EDGE_PX,
): void {
  const { width, height } = getCroppedSize(shape, source, maxEdge);
  const target = new ImageData(width, height);
  straighten(source, target, shape);
  canvas.width = width;
  canvas.height = height;
  getContext(canvas).putImageData(target, 0, 0);
}

/** Cuts out the shape, flattens it into a rectangle and turns it */
export async function cropImage(file: File, shape: CropShape): Promise<File> {
  const source = await readPixels(file, SOURCE_MAX_EDGE_PX);
  if (!source) throw new Error('This browser cannot read the image');

  const canvas = document.createElement('canvas');
  drawCropped(canvas, source, shape);
  const blob = await canvasToJpeg(canvas, CROP_JPEG_QUALITY);
  return new File([blob], file.name, { type: blob.type });
}

/**
 * Cuts out many shapes from one photo, reading its pixels only once. Each result is shrunk to fit
 * within `maxEdge`, and is null for a shape that can't be flattened.
 */
export async function cropImages(
  file: File,
  shapes: CropShape[],
  maxEdge = MAX_EDGE_PX,
): Promise<(File | null)[]> {
  const source = await readPixels(file, SOURCE_MAX_EDGE_PX);
  if (!source) throw new Error('This browser cannot read the image');

  const canvas = document.createElement('canvas');
  const results: (File | null)[] = [];
  for (const [i, shape] of shapes.entries()) {
    if (!isShapeValid(shape)) {
      results.push(null);
      continue;
    }
    drawCropped(canvas, source, shape, maxEdge);
    const blob = await canvasToJpeg(canvas, CROP_JPEG_QUALITY);
    results.push(new File([blob], `${i + 1}.jpg`, { type: blob.type }));
  }
  return results;
}

/** Copies a region of a photo into a new image, at the photo's full detail up to `maxEdge` */
export async function cutRegion(
  file: File,
  region: Region,
  maxEdge = SOURCE_MAX_EDGE_PX,
): Promise<File> {
  const source = await readPixels(file, maxEdge);
  if (!source) throw new Error('This browser cannot read the image');

  const left = Math.floor(region.left * source.width);
  const top = Math.floor(region.top * source.height);
  const width = Math.max(1, Math.round(region.width * source.width));
  const height = Math.max(1, Math.round(region.height * source.height));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  getContext(canvas).putImageData(source, -left, -top, left, top, width, height);
  const blob = await canvasToJpeg(canvas, CROP_JPEG_QUALITY);
  return new File([blob], file.name, { type: blob.type });
}
