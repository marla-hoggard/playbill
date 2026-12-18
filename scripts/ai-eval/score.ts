import type { Corners, Labels, Point } from '../label-headshots/labels';
import type { FoundHeadshot } from '@/types/ai';

/**
 * Corner error is measured as a fraction of the headshot's size (the square root of its area),
 * so a big and a small headshot can be compared. A crop trimmed inward by this much on each side
 * hides an error of this size, so headshots within it could be accepted without adjusting.
 */
export const ACCEPTABLE_ERROR = 0.015;

export interface PhotoScore {
  /** Each labeled headshot's worst corner error, or null when the AI missed it */
  worstErrors: (number | null)[];
  /** Every corner error, for the matched headshots */
  cornerErrors: number[];
  missed: number;
  /** Headshots the AI found that aren't in the labels */
  extra: number;
  /** Names that match the label exactly */
  namesCorrect: number;
  wrongNames: { expected: string; found: string }[];
}

interface Size {
  width: number;
  height: number;
}

const toPixels = (p: Point, { width, height }: Size) => ({ x: p.x * width, y: p.y * height });

function centroid(corners: Corners, size: Size) {
  const points = corners.map((p) => toPixels(p, size));
  return {
    x: points.reduce((sum, p) => sum + p.x, 0) / 4,
    y: points.reduce((sum, p) => sum + p.y, 0) / 4,
  };
}

/** The square root of the quadrilateral's area, in pixels (the shoelace formula) */
function sizeOf(corners: Corners, size: Size): number {
  const points = corners.map((p) => toPixels(p, size));
  let area = 0;
  points.forEach((p, i) => {
    const next = points[(i + 1) % 4];
    area += p.x * next.y - next.x * p.y;
  });
  return Math.sqrt(Math.abs(area) / 2);
}

const distance = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);

/**
 * Pairs each found headshot with the labeled one nearest to it, by their centers, then measures
 * how far each corner is from where it should be. Order isn't scored, since the names show it.
 */
export function scorePhoto(labels: Labels, found: FoundHeadshot[], size: Size): PhotoScore {
  const pairs: { label: number; found: number; distance: number }[] = [];
  labels.headshots.forEach((label, li) => {
    const labelCenter = centroid(label.corners, size);
    const maxDistance = sizeOf(label.corners, size) / 2;
    found.forEach((f, fi) => {
      const d = distance(labelCenter, centroid(f.corners, size));
      if (d < maxDistance) pairs.push({ label: li, found: fi, distance: d });
    });
  });
  pairs.sort((a, b) => a.distance - b.distance);

  const matchedFound = new Set<number>();
  const matchFor = new Map<number, number>();
  for (const pair of pairs) {
    if (matchFor.has(pair.label) || matchedFound.has(pair.found)) continue;
    matchFor.set(pair.label, pair.found);
    matchedFound.add(pair.found);
  }

  const score: PhotoScore = {
    worstErrors: [],
    cornerErrors: [],
    missed: 0,
    extra: found.length - matchedFound.size,
    namesCorrect: 0,
    wrongNames: [],
  };
  labels.headshots.forEach((label, li) => {
    const fi = matchFor.get(li);
    if (fi === undefined) {
      score.missed++;
      score.worstErrors.push(null);
      return;
    }
    const match = found[fi];
    const headshotSize = sizeOf(label.corners, size);
    const errors = label.corners.map(
      (p, ci) => distance(toPixels(p, size), toPixels(match.corners[ci], size)) / headshotSize,
    );
    score.cornerErrors.push(...errors);
    score.worstErrors.push(Math.max(...errors));
    if (match.name === label.name) score.namesCorrect++;
    else score.wrongNames.push({ expected: label.name, found: match.name });
  });
  return score;
}

const percentile = (values: number[], p: number) => {
  if (!values.length) return NaN;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
};

/** Totals for one strategy across every photo */
export function summarize(scores: PhotoScore[]) {
  const worst = scores.flatMap((s) => s.worstErrors);
  const corners = scores.flatMap((s) => s.cornerErrors);
  const matched = worst.filter((e): e is number => e !== null);
  return {
    headshots: worst.length,
    missed: scores.reduce((sum, s) => sum + s.missed, 0),
    extra: scores.reduce((sum, s) => sum + s.extra, 0),
    namesCorrect: scores.reduce((sum, s) => sum + s.namesCorrect, 0),
    medianCorner: percentile(corners, 0.5),
    p90Corner: percentile(corners, 0.9),
    maxCorner: corners.length ? Math.max(...corners) : NaN,
    /** Share of labeled headshots whose every corner is within ACCEPTABLE_ERROR */
    acceptable: matched.filter((e) => e <= ACCEPTABLE_ERROR).length / worst.length,
    /** The same, within twice that */
    nearlyAcceptable: matched.filter((e) => e <= ACCEPTABLE_ERROR * 2).length / worst.length,
  };
}
