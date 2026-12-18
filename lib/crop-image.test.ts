import { describe, expect, it } from 'vitest';
import {
  adjustShape,
  createRotationMap,
  createShapeMap,
  createStraightShape,
  type CropShape,
  DEFAULT_CROP_SHAPE,
  getShapeWithMargin,
  getCroppedSize,
  getRegionAround,
  getTargetPoint,
  insetShape,
  isShapeValid,
  type Point,
  shapeInPhoto,
  shapeInRegion,
  straighten,
} from './crop-image';

const { curves: STRAIGHT, rotation } = DEFAULT_CROP_SHAPE;

/** The full photo, with a top side that passes through the given points */
function curveTop(...points: [position: number, y: number][]): CropShape {
  const top = points.map(([position, y]) => ({ position, offset: { x: 0, y } }));
  return { ...FULL, curves: [top, STRAIGHT[1], STRAIGHT[2], STRAIGHT[3]] };
}

const FULL: CropShape = {
  corners: [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 0, y: 1 },
  ],
  curves: STRAIGHT,
  rotation,
};
// A page photographed from below, so its top looks narrower
const TILTED: CropShape = {
  corners: [
    { x: 0.3, y: 0.1 },
    { x: 0.7, y: 0.1 },
    { x: 0.9, y: 0.9 },
    { x: 0.1, y: 0.9 },
  ],
  curves: STRAIGHT,
  rotation,
};
const SQUARE_PHOTO = { width: 1000, height: 1000 };

function expectPoint(actual: Point, expected: Point) {
  expect(actual.x).toBeCloseTo(expected.x);
  expect(actual.y).toBeCloseTo(expected.y);
}

describe('createShapeMap', () => {
  it('maps each corner of the result to the matching corner in the photo', () => {
    const map = createShapeMap({
      ...TILTED,
      curves: curveTop([0.2, 0.05], [0.6, 0.02]).curves,
    });

    FULL.corners.forEach((corner, i) => {
      expectPoint(map(corner), TILTED.corners[i]);
    });
  });

  it('corrects perspective, so the middle of the page is where its diagonals cross', () => {
    // An even stretch would give a y of 0.5
    expectPoint(createShapeMap(TILTED)({ x: 0.5, y: 0.5 }), {
      x: 0.5,
      y: 0.1 + 0.8 / 3,
    });
  });

  it('follows a curved side, fading out towards the opposite side', () => {
    const map = createShapeMap(curveTop([0.2, 0.1], [0.6, 0.02]));

    expectPoint(map({ x: 0.2, y: 0 }), { x: 0.2, y: 0.1 });
    expectPoint(map({ x: 0.6, y: 0 }), { x: 0.6, y: 0.02 });
    expectPoint(map({ x: 0.2, y: 0.5 }), { x: 0.2, y: 0.55 });
    expectPoint(map({ x: 0.2, y: 1 }), { x: 0.2, y: 1 });
  });

  it('does not swing past the points after a sharp curl', () => {
    const map = createShapeMap(curveTop([0.1, 0.1], [0.5, 0]));

    for (let x = 0; x <= 1; x += 0.05) {
      const { y } = map({ x, y: 0 });
      expect(y).toBeGreaterThanOrEqual(-1e-9);
      expect(y).toBeLessThanOrEqual(0.1 + 1e-9);
    }
  });
});

describe('isShapeValid', () => {
  it('accepts ordinary shapes', () => {
    expect(isShapeValid(DEFAULT_CROP_SHAPE)).toBe(true);
    expect(isShapeValid(FULL)).toBe(true);
    expect(isShapeValid(TILTED)).toBe(true);
  });

  it('rejects crossed, dented and collapsed corners', () => {
    const [a, b, c, d] = FULL.corners;
    const withCorners = (corners: CropShape['corners']) =>
      isShapeValid({ ...FULL, corners });

    expect(withCorners([b, a, c, d])).toBe(false);
    expect(withCorners([{ x: 0.8, y: 0.8 }, b, c, d])).toBe(false);
    expect(withCorners([a, a, c, d])).toBe(false);
  });

  it('rejects a side curved past the opposite one', () => {
    expect(isShapeValid(curveTop([0.2, 0.2], [0.6, 0.1]))).toBe(true);
    expect(isShapeValid(curveTop([0.2, 1.2], [0.6, 1.2]))).toBe(false);
  });
});

describe('adjustShape', () => {
  it('moves one corner, stopping at the edge of the photo', () => {
    const target = { type: 'corner', index: 1 } as const;
    const moved = adjustShape(TILTED, target, { x: 0.1, y: -5 }, SQUARE_PHOTO);

    expectPoint(moved.corners[1], { x: 0.8, y: 0 });
    expect(moved.corners[0]).toEqual(TILTED.corners[0]);
    expect(moved.corners[2]).toEqual(TILTED.corners[2]);
  });

  it('moves a curve point exactly where it is dragged, leaving the corners', () => {
    const photo = { width: 1000, height: 2000 };
    for (const side of [0, 1, 2, 3]) {
      const target = { type: 'curve', side, index: 0 } as const;
      const before = getTargetPoint(TILTED, target);
      const after = adjustShape(TILTED, target, { x: 0.03, y: 0.04 }, photo);

      expect(after.corners).toEqual(TILTED.corners);
      const point = getTargetPoint(after, target);
      expect(point.x).toBeCloseTo(before.x + 0.03, 6);
      expect(point.y).toBeCloseTo(before.y + 0.04, 6);
    }
  });

  it('keeps curve points in order', () => {
    const target = { type: 'curve', side: 0, index: 0 } as const;
    const { curves } = adjustShape(FULL, target, { x: 5, y: 0 }, SQUARE_PHOTO);

    expect(curves[0][0].position).toBeLessThan(curves[0][1].position);
  });

  it('moves the whole shape, keeping its size at the edge of the photo', () => {
    const moved = adjustShape(
      TILTED,
      { type: 'whole' },
      { x: 5, y: -0.05 },
      SQUARE_PHOTO,
    );

    TILTED.corners.forEach(({ x, y }, i) => {
      expectPoint(moved.corners[i], { x: x + 0.1, y: y - 0.05 });
    });
  });
});

describe('getCroppedSize', () => {
  it('averages opposite sides', () => {
    expect(getCroppedSize(TILTED, SQUARE_PHOTO)).toEqual({
      width: 600,
      height: 825,
    });
  });

  it('limits the longest side', () => {
    expect(getCroppedSize(FULL, { width: 2250, height: 3000 })).toEqual({
      width: 1500,
      height: 2000,
    });
  });
});

describe('createRotationMap', () => {
  const SIZE = { width: 600, height: 900 };

  it('changes nothing at 0 degrees', () => {
    expectPoint(createRotationMap(0, SIZE)({ x: 0.2, y: 0.9 }), {
      x: 0.2,
      y: 0.9,
    });
  });

  it('turns the image clockwise', () => {
    // Clockwise moves the left of the image up, so what's shown there comes from lower down
    const point = createRotationMap(5, SIZE)({ x: 0, y: 0.5 });
    expect(point.y).toBeGreaterThan(0.5);
  });

  it('never shows anything beyond the edges', () => {
    for (const degrees of [-10, -1, 3, 10]) {
      const rotate = createRotationMap(degrees, SIZE);
      for (const corner of FULL.corners) {
        const { x, y } = rotate(corner);
        expect(Math.min(x, y)).toBeGreaterThanOrEqual(-1e-9);
        expect(Math.max(x, y)).toBeLessThanOrEqual(1 + 1e-9);
      }
    }
  });
});

describe('straighten', () => {
  const createPixels = (width: number, height: number) => ({
    width,
    height,
    data: new Uint8ClampedArray(width * height * 4),
  });

  it('copies the image unchanged when the shape covers all of it', () => {
    const source = createPixels(4, 3);
    source.data.forEach((_, i) => (source.data[i] = i * 5));
    const target = createPixels(4, 3);

    straighten(source, target, FULL);

    expect(target.data).toEqual(source.data);
  });

  it('leaves out what is beyond a curved side', () => {
    // Red below the curve of the shape, and blue above it
    const shape = curveTop([0.2, 0.3], [0.6, 0.1]);
    const toPhoto = createShapeMap(shape);
    const source = createPixels(100, 100);
    for (let i = 0; i < 100 * 100; i++) {
      const x = ((i % 100) + 0.5) / 100;
      const isInside = Math.floor(i / 100) >= toPhoto({ x, y: 0 }).y * 100 - 2;
      source.data.set(isInside ? [255, 0, 0, 255] : [0, 0, 255, 255], i * 4);
    }
    const target = createPixels(20, 20);

    straighten(source, target, shape);

    for (let i = 0; i < 20 * 20; i++) {
      expect([...target.data.slice(i * 4, i * 4 + 4)]).toEqual([
        255, 0, 0, 255,
      ]);
    }
  });
});

describe('createStraightShape', () => {
  it('outlines the corners with straight sides and no rotation', () => {
    const shape = createStraightShape(TILTED.corners);

    expect(shape).toEqual(TILTED);
    expect(isShapeValid(shape)).toBe(true);
  });
});

describe('insetShape', () => {
  it('moves each side of a rectangle inward by the fraction', () => {
    const { corners } = insetShape(FULL, 0.1);

    expectPoint(corners[0], { x: 0.1, y: 0.1 });
    expectPoint(corners[1], { x: 0.9, y: 0.1 });
    expectPoint(corners[2], { x: 0.9, y: 0.9 });
    expectPoint(corners[3], { x: 0.1, y: 0.9 });
  });

  it('follows the perspective of a tilted outline', () => {
    const inset = insetShape(TILTED, 0.05);
    const toPhoto = createShapeMap(TILTED);

    // The new corners are the old outline's points 5% in from each corner, not evenly shrunk
    expectPoint(inset.corners[0], toPhoto({ x: 0.05, y: 0.05 }));
    expectPoint(inset.corners[2], toPhoto({ x: 0.95, y: 0.95 }));
    expect(isShapeValid(inset)).toBe(true);
  });

  it('keeps the rotation', () => {
    expect(insetShape({ ...FULL, rotation: 3 }, 0.02).rotation).toBe(3);
  });
});

describe('regions', () => {
  const HEADSHOT = createStraightShape([
    { x: 0.2, y: 0.3 },
    { x: 0.4, y: 0.3 },
    { x: 0.4, y: 0.6 },
    { x: 0.2, y: 0.6 },
  ]);

  it('finds the part of the photo around a shape, with padding', () => {
    const region = getRegionAround(HEADSHOT, 0.5);

    expect(region.left).toBeCloseTo(0.1);
    expect(region.top).toBeCloseTo(0.15);
    expect(region.width).toBeCloseTo(0.4);
    expect(region.height).toBeCloseTo(0.6);
  });

  it('stops the region at the edges of the photo', () => {
    const region = getRegionAround(FULL, 0.5);

    expect(region).toEqual({ left: 0, top: 0, width: 1, height: 1 });
  });

  it('moves a shape into a region and back without changing it', () => {
    const bent = adjustShape(
      { ...HEADSHOT, rotation: 2 },
      { type: 'curve', side: 0, index: 0 },
      { x: 0, y: -0.02 },
      SQUARE_PHOTO,
    );
    const region = getRegionAround(bent, 0.5);

    const inRegion = shapeInRegion(bent, region);
    const back = shapeInPhoto(inRegion, region);

    back.corners.forEach((p, i) => expectPoint(p, bent.corners[i]));
    back.curves.forEach((curve, side) =>
      curve.forEach((point, i) => {
        expect(point.position).toBeCloseTo(bent.curves[side][i].position);
        expectPoint(point.offset, bent.curves[side][i].offset);
      }),
    );
    expect(back.rotation).toBe(2);
  });

  it('outlines the same part of the photo from within the region', () => {
    const region = getRegionAround(HEADSHOT, 0.5);
    const inRegion = shapeInRegion(HEADSHOT, region);

    // The middle of the headshot, found through the region, is the same point in the photo
    const middle = createShapeMap(inRegion)({ x: 0.5, y: 0.5 });
    expectPoint(
      { x: region.left + middle.x * region.width, y: region.top + middle.y * region.height },
      createShapeMap(HEADSHOT)({ x: 0.5, y: 0.5 }),
    );
  });
});

describe('getShapeWithMargin', () => {
  const MIDDLE: CropShape = createStraightShape([
    { x: 0.3, y: 0.3 },
    { x: 0.5, y: 0.3 },
    { x: 0.5, y: 0.6 },
    { x: 0.3, y: 0.6 },
  ]);

  it('grows the outline by the margin on every side', () => {
    const { shape } = getShapeWithMargin(MIDDLE, 0.25);

    expectPoint(shape.corners[0], { x: 0.25, y: 0.225 });
    expectPoint(shape.corners[2], { x: 0.55, y: 0.675 });
  });

  it('places the original outline within the grown one', () => {
    const { shape, frame } = getShapeWithMargin(MIDDLE, 0.25);
    const toPhoto = createShapeMap(shape);

    // The frame's corners in the grown crop are the original outline's corners in the photo
    expectPoint(toPhoto({ x: frame.left, y: frame.top }), MIDDLE.corners[0]);
    expectPoint(
      toPhoto({ x: frame.left + frame.width, y: frame.top + frame.height }),
      MIDDLE.corners[2],
    );
  });

  it('places the frame exactly on a tilted outline too', () => {
    const { shape, frame } = getShapeWithMargin(TILTED, 0.1);
    const toPhoto = createShapeMap(shape);

    expectPoint(toPhoto({ x: frame.left + frame.width, y: frame.top }), TILTED.corners[1]);
    expectPoint(toPhoto({ x: frame.left, y: frame.top + frame.height }), TILTED.corners[3]);
  });
});
